// The library's rules, expressed as functions over the database. The HTTP layer
// in api.js only translates requests and responses; every decision about what
// a reservation may do next lives here so it can be tested without a server.
import { randomBytes } from 'node:crypto';
import {
  hashPassword, verifyPassword, transaction,
} from './db.js';
import {
  reservationId, reviewId, memberId,
} from './ids.js';

// The library's terms. The client shows the same figures (21 days, four days,
// two renewals) as its own copy, so changing one here means changing the views.
const LOAN_DAYS = 21;
const HOLD_DAYS = 4;
const MAX_RENEWALS = 2;

const PAGE_DEFAULT = 24;
const PAGE_MAX = 60;

const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const days = (n) => n * DAY;

// Every failure carries the code the contract declares for it.
export class LibraryError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const invalid = (message) => new LibraryError('INVALID_ARGUMENT', message);
const notFound = (message) => new LibraryError('NOT_FOUND', message);
const precondition = (message) => new LibraryError('FAILED_PRECONDITION', message);

// ---------------------------------------------------------------------------
// Row shaping: rows in, contract shapes out.

const locationShape = (r) => ({
  id: r.id,
  name: r.name,
  address: r.address,
  hours: r.hours,
  titles: r.titles ?? 0,
  create_time: r.created_at,
  update_time: r.created_at,
});

const memberShape = (r) => ({
  id: r.id,
  display_name: r.display_name,
  email: r.email,
  joined_at: r.joined_at,
  create_time: r.created_at,
  update_time: r.updated_at,
});

// Internet Archive records use MARC language codes; a catalog shows the name.
const LANGUAGES = {
  eng: 'English', fre: 'French', fra: 'French', ger: 'German', deu: 'German',
  lat: 'Latin', ita: 'Italian', spa: 'Spanish', dut: 'Dutch', nld: 'Dutch',
  por: 'Portuguese', rus: 'Russian', swe: 'Swedish', dan: 'Danish',
  nor: 'Norwegian', gre: 'Greek', grc: 'Ancient Greek', heb: 'Hebrew',
  ara: 'Arabic', chi: 'Chinese', zho: 'Chinese', jpn: 'Japanese',
  pol: 'Polish', cze: 'Czech', hun: 'Hungarian', fin: 'Finnish',
  tur: 'Turkish', per: 'Persian', san: 'Sanskrit', wel: 'Welsh',
  gle: 'Irish', gae: 'Scottish Gaelic', cat: 'Catalan', rum: 'Romanian',
  srp: 'Serbian', hrv: 'Croatian', bul: 'Bulgarian', ukr: 'Ukrainian',
};
const languageName = (code) => {
  if (!code) return null;
  const value = String(code).split(/[;,]/)[0].trim().toLowerCase();
  return LANGUAGES[value] ?? (value.length > 3 ? value : null);
};

// A catalog description can run to a few thousand characters. The page reads
// better with the opening; the whole record stays in the database.
function displayDescription(text_) {
  let value = String(text_ ?? '').trim();
  // Internet Archive descriptions sometimes open with a fragment left over
  // from the title line, such as "My captain!)". Start at the first complete
  // sentence when the opening is lower-case or unbalanced.
  const firstBreak = value.search(/(?<=[.!?])\s+[A-Z]/);
  const opening = firstBreak > 0 ? value.slice(0, firstBreak + 1) : value;
  const unbalanced = (opening.match(/\(/g) ?? []).length !== (opening.match(/\)/g) ?? []).length;
  if (firstBreak > -1 && firstBreak < 160 && (/^[a-z]/.test(value) || unbalanced)) {
    value = value.slice(firstBreak + 1).trim();
  }
  value = value.charAt(0).toUpperCase() + value.slice(1);
  if (value.length <= 700) return value;
  const cut = value.slice(0, 700);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(' '));
  return `${cut.slice(0, stop > 240 ? stop : 700).trim()}…`;
}

// The contract declares some fields optional and no field nullable, so a
// missing value is left out rather than sent as null.
const dropNulls = (row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v != null));

// The contract names a book's branch as an object of id and name, and its
// columns as snake_case versions of the fields below. This is the one place the
// database's names and the contract's names meet.
const bookShape = (r) => dropNulls({
  id: r.id,
  title: r.title,
  author: r.author,
  year: r.year,
  publisher: r.publisher || null,
  language: languageName(r.language),
  description: displayDescription(r.description),
  genre: r.genre,
  location: { id: r.location_id, name: r.location_name },
  shelf_mark: r.shelf_mark,
  copies: r.copies,
  available_copies: r.available_copies,
  waiting: r.waiting,
  rating: r.rating ?? null,
  review_count: r.review_count ?? 0,
  source_url: r.source_url || null,
  create_time: r.created_at,
  update_time: r.updated_at,
});

const cardShape = (r) => dropNulls({
  id: r.id,
  title: r.title,
  author: r.author,
  year: r.year,
  genre: r.genre,
  location_name: r.location_name,
  copies: r.copies,
  available_copies: r.available_copies,
  waiting: r.waiting,
  rating: r.rating ?? null,
  review_count: r.review_count ?? 0,
});

const reservationShape = (r) => dropNulls({
  id: r.id,
  book: {
    id: r.book_id,
    title: r.book_title,
    author: r.book_author,
    year: r.book_year,
    genre: r.book_genre,
    shelf_mark: r.book_shelf_mark,
  },
  status: r.status,
  position: r.position ?? null,
  expires_at: r.expires_at ?? null,
  due_at: r.due_at ?? null,
  renewals: r.renewals,
  create_time: r.created_at,
  update_time: r.updated_at,
});

const reviewShape = (r) => ({
  id: r.id,
  book: { id: r.book_id, title: r.book_title, author: r.book_author },
  member: { id: r.member_id, display_name: r.member_name },
  rating: r.rating,
  body: r.body,
  create_time: r.created_at,
  update_time: r.updated_at,
});

// ---------------------------------------------------------------------------
// SQL shared by many reads.

// Availability and queue depth are derived from reservations, never stored, so
// they cannot drift from the queue itself.
const BOOK_SELECT = `
  SELECT b.*, l.name AS location_name,
    b.copies - (
      SELECT COUNT(*) FROM reservations r
      WHERE r.book_id = b.id AND r.status = 'ON_LOAN'
    ) - (
      SELECT COUNT(*) FROM reservations r
      WHERE r.book_id = b.id AND r.status = 'READY'
    ) AS available_copies,
    (
      SELECT COUNT(*) FROM reservations r
      WHERE r.book_id = b.id AND r.status IN ('QUEUED', 'READY')
    ) AS waiting,
    (SELECT ROUND(AVG(v.rating), 1) FROM reviews v WHERE v.book_id = b.id) AS rating,
    (SELECT COUNT(*) FROM reviews v WHERE v.book_id = b.id) AS review_count
  FROM books b
  JOIN locations l ON l.id = b.location_id
`;

const RESERVATION_SELECT = `
  SELECT r.*, b.title AS book_title, b.author AS book_author, b.year AS book_year,
    b.genre AS book_genre, b.shelf_mark AS book_shelf_mark
  FROM reservations r
  JOIN books b ON b.id = r.book_id
`;

const REVIEW_SELECT = `
  SELECT v.*, b.title AS book_title, b.author AS book_author, m.display_name AS member_name
  FROM reviews v
  JOIN books b ON b.id = v.book_id
  JOIN members m ON m.id = v.member_id
`;

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Paging
//
// Every list pages by keyset, never by offset: the cursor carries the sort key
// of the last row on the page, and the next query asks for rows strictly after
// it. Cursors are opaque base64url JSON so a caller cannot assemble one by
// accident, and a malformed one is a request error rather than a silent reset.

const encodeCursor = (key) => Buffer.from(JSON.stringify(key)).toString('base64url');

function decodeCursor(cursor, expected) {
  if (!cursor) return null;
  let key;
  try {
    key = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw invalid('That page cursor is not readable. Omit it to start from the first page.');
  }
  if (!Array.isArray(key) || key.length !== expected) {
    throw invalid('That page cursor belongs to a different list. Omit it to start from the first page.');
  }
  return key;
}

// The contract declares limit's type but not its floor, so a whole number of at
// least 1 is checked here; the page-size ceiling is the library's own policy.
function pageLimit(limit) {
  if (limit == null) return PAGE_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1) throw invalid('limit must be a whole number of at least 1.');
  return Math.min(limit, PAGE_MAX);
}

// Builds the "strictly after this key" predicate for a composite sort.
// columns: SQL expressions; descending: which of them sort high-to-low.
// Returns a clause and its bound parameters, or null on the first page.
function keysetAfter(columns, descending, key) {
  if (!key) return null;
  const parts = [];
  const params = [];
  for (let i = 0; i < columns.length; i += 1) {
    const equal = [];
    for (let j = 0; j < i; j += 1) equal.push(`${columns[j]} = ?`);
    const op = descending[i] ? '<' : '>';
    parts.push(`(${[...equal, `${columns[i]} ${op} ?`].join(' AND ')})`);
    params.push(...key.slice(0, i), key[i]);
  }
  return { clause: `(${parts.join(' OR ')})`, params };
}

// Runs one page of a query.
//
// `inner` is a complete SELECT with its own filters; it is wrapped so the
// keyset predicate can name the ordering columns by their bare names, and so
// every sort shares one query shape. The cursor holds the ordering key of the
// last row on the previous page.
function readPage(db, { inner, params, order, descending, limit, cursor }) {
  const size = pageLimit(limit);
  const key = decodeCursor(cursor, order.length);
  const after = keysetAfter(order, descending, key);
  const direction = order.map((column, i) => (descending[i] ? `${column} DESC` : column));
  const sql = `SELECT * FROM (${inner}) AS s${after ? ` WHERE ${after.clause}` : ''}
    ORDER BY ${direction.join(', ')} LIMIT ?`;
  const rows = db.prepare(sql).all(...params, ...(after?.params ?? []), size + 1);
  const more = rows.length > size;
  const items = more ? rows.slice(0, size) : rows;
  const last = items[items.length - 1];
  return {
    items,
    next: more ? encodeCursor(keyOfRow(last, order)) : null,
  };
}

// The key of a row, read from the column the ORDER BY names. Ordering
// expressions are plain columns, optionally with COLLATE NOCASE.
function keyOfRow(row, columns) {
  return columns.map((c) => row[c
    .replace(/^s\./, '')
    .replace(/ COLLATE NOCASE$/, '')
    .replace(/ (ASC|DESC)$/i, '')]);
}

// ---------------------------------------------------------------------------
// Catalog

// The contract's sort vocabulary is a list of field names, each optionally
// prefixed with -, so `sort=-create_time` is newest first and `sort=author` is
// alphabetical. Each plan carries its own directions: relevance ranks best
// match first and breaks ties by newest accession, while the others are plain
// ascending orders. Every plan ends with the id, so a cursor never repeats or
// skips a row whose sort key is shared. A leading - reverses only the first
// column, which keeps the tiebreakers stable.
function sortPlan(plans, sort) {
  const names = Object.keys(plans);
  const [first = names[0]] = Array.isArray(sort) ? sort : [String(sort ?? names[0])];
  const descending = String(first).startsWith('-');
  const field = String(first).replace(/^-/, '');
  const plan = plans[field];
  if (!plan) throw invalid(`sort must be one of ${names.join(', ')}.`);
  // A leading - reverses the field's default direction rather than forcing it
  // to descending: reviews default to newest first, so -rating has to mean the
  // opposite of what rating means.
  return {
    order: plan.order,
    descending: descending
      ? [!plan.descending[0], ...plan.descending.slice(1)]
      : plan.descending,
  };
}

// Search matches every word against the title, author, and description. Words
// are bound as parameters, and LIKE metacharacters in the query are escaped so
// a search is never read as a pattern.
const escapeLike = (v) => String(v).replace(/[\\%_]/g, (c) => `\\${c}`);
const like = (column) => `lower(b.${column}) LIKE ? ESCAPE '\\'`;
const contains = (term) => `%${escapeLike(term)}%`;

// A title hit scores 0, an author hit 1, a description hit 2, so ordering by
// the sum puts titles whose title matches above the rest.
function relevance(terms) {
  // Two tests per term: title first, then author; anything else scores 2.
  const score = terms
    .map(() => `(CASE WHEN ${like('title')} THEN 0 WHEN ${like('author')} THEN 1 ELSE 2 END)`)
    .join(' + ');
  const params = terms.flatMap((t) => [contains(t), contains(t)]);
  return { score, params };
}

export function searchBooks(db, {
  text: query = '', genre = null, location_id: locationId = null,
  available_only: availableOnly = false, sort, limit, cursor,
} = {}) {
  const trimmed = String(query ?? '').trim();
  // An empty search has nothing to rank; the page shows a prompt instead.
  if (trimmed.length === 0) throw invalid('Enter a word or two to search for.');

  const terms = trimmed.toLowerCase().split(/\s+/).slice(0, 8);
  const where = [];
  const whereParams = [];
  for (const term of terms) {
    where.push(`(${like('title')} OR ${like('author')} OR ${like('description')})`);
    whereParams.push(contains(term), contains(term), contains(term));
  }
  if (genre) { where.push('b.genre = ?'); whereParams.push(genre); }
  if (locationId) { where.push('b.location_id = ?'); whereParams.push(locationId); }
  if (availableOnly) where.push("b.copies > (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status IN ('ON_LOAN','READY'))");

  const { score, params: scoreParams } = relevance(terms);
  const source = `${BOOK_SELECT.replace('FROM books b', `, ${score} AS score FROM books b`)}
    WHERE ${where.join(' AND ')}`;

  const { order, descending } = sortPlan({
    relevance: { order: ['score', 'created_at', 'id'], descending: [false, true, false] },
    title: { order: ['title COLLATE NOCASE', 'id'], descending: [false, false] },
    year: { order: ['year', 'title COLLATE NOCASE', 'id'], descending: [false, false, false] },
    create_time: { order: ['created_at', 'id'], descending: [true, false] },
  }, sort);
  const page = readPage(db, {
    inner: source,
    params: [...scoreParams, ...whereParams],
    order,
    descending,
    limit,
    cursor,
  });
  return { items: page.items.map(cardShape), next: page.next };
}

// The browse path: filter and sort the catalog without search terms.
export function listBooks(db, {
  title, author, year, genre, location_id: locationId, sort, limit, cursor,
} = {}) {
  const where = [];
  const params = [];
  if (title) { where.push(`${like('title')}`); params.push(contains(title)); }
  if (author) { where.push(`${like('author')}`); params.push(contains(author)); }
  if (year != null) { where.push('b.year = ?'); params.push(year); }
  if (genre) { where.push('b.genre = ?'); params.push(genre); }
  if (locationId) { where.push('b.location_id = ?'); params.push(locationId); }

  const { order, descending } = sortPlan({
    title: { order: ['title COLLATE NOCASE', 'id'], descending: [false, false] },
    author: { order: ['author COLLATE NOCASE', 'title COLLATE NOCASE', 'id'], descending: [false, false, false] },
    year: { order: ['year', 'title COLLATE NOCASE', 'id'], descending: [false, false, false] },
    create_time: { order: ['created_at', 'id'], descending: [true, false] },
  }, sort);
  const page = readPage(db, {
    inner: `${BOOK_SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`,
    params,
    order,
    descending,
    limit,
    cursor,
  });
  return { items: page.items.map(bookShape), next: page.next };
}

const LOCATION_SELECT = `
  SELECT l.*, (SELECT COUNT(*) FROM books b WHERE b.location_id = l.id) AS titles
  FROM locations l
`;

// The contract lets a caller filter by name, sort by it, and page the branches
// like any other list, so this is a page rather than a bare array.
export function listLocations(db, { name, sort, limit, cursor } = {}) {
  const where = [];
  const params = [];
  if (name) { where.push('lower(l.name) LIKE ?'); params.push(`%${escapeLike(String(name).toLowerCase())}%`); }
  const { order, descending } = sortPlan({
    name: { order: ['name COLLATE NOCASE', 'id'], descending: [false, false] },
  }, sort);
  const page = readPage(db, {
    inner: `${LOCATION_SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`,
    params,
    order,
    descending,
    limit,
    cursor,
  });
  return { items: page.items.map(locationShape), next: page.next };
}

export function getLocation(db, id) {
  const row = db.prepare(`
    SELECT l.*, (SELECT COUNT(*) FROM books b WHERE b.location_id = l.id) AS titles
    FROM locations l WHERE l.id = ?
  `).get(id);
  if (!row) throw notFound('That branch is not in the catalog.');
  return locationShape(row);
}

export function getBook(db, id) {
  const row = db.prepare(`${BOOK_SELECT} WHERE b.id = ?`).get(id);
  if (!row) throw notFound('That title is not in the catalog.');
  return bookShape(row);
}

// The batch get the contract generates from @resource(get: MANY): the books
// asked for, in the order asked for, or NOT_FOUND if any one is missing.
export function getBooks(db, ids) {
  return ids.map((id) => {
    const row = db.prepare(`${BOOK_SELECT} WHERE b.id = ?`).get(id);
    if (!row) throw notFound(`The title ${id} is not in the catalog.`);
    return bookShape(row);
  });
}

// ---------------------------------------------------------------------------
// Accounts

const nowIso = () => new Date().toISOString();

// The contract's own field names arrive here unchanged: display_name, email,
// password, book_id. Nothing renames them on the way in.
export function join(db, { display_name: displayName, email, password }) {
  const name = String(displayName ?? '').trim();
  const address = String(email ?? '').trim().toLowerCase();

  const exists = db.prepare('SELECT 1 FROM members WHERE email = ?').get(address);
  if (exists) throw new LibraryError('ALREADY_EXISTS', 'An account with that email already exists.');

  const next = db.prepare('SELECT COALESCE(MAX(CAST(substr(id, 4) AS INTEGER)), 0) + 1 AS n FROM members').get().n;
  const id = memberId(next);
  const at = nowIso();
  transaction(db, () => {
    db.prepare(`INSERT INTO members (id, display_name, email, password_hash, joined_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(id, name, address, hashPassword(password), at.slice(0, 10), at, at);
  });
  return memberShape(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
}

export function signIn(db, { email, password }) {
  const address = String(email ?? '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM members WHERE email = ?').get(address);
  // Verify against a dummy hash when no account matches so timing does not
  // reveal which addresses are registered.
  const ok = row ? verifyPassword(password, row.password_hash) : verifyPassword(password, DUMMY);
  if (!row || !ok) throw notFound('That email and password do not match an account.');
  return memberShape(row);
}

const SESSION_DAYS = 30;
const DUMMY = hashPassword('3f0c0d7e-a-placeholder-password');

export function startSession(db, memberId_) {
  const token = randomBytes(32).toString('base64url');
  const created = nowIso();
  const expires = iso(Date.now() + days(SESSION_DAYS));
  db.prepare('INSERT INTO sessions (token, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, memberId_, created, expires);
  return { token, expires };
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

// The session's member, already in the contract's shape: the password hash is
// never read out of the table, let alone sent.
export function memberForToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT m.id, m.display_name, m.email, m.joined_at, m.created_at, m.updated_at, s.expires_at
    FROM sessions s JOIN members m ON m.id = s.member_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  if (row.expires_at <= nowIso()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

export function sweepSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
}

// ---------------------------------------------------------------------------
// Reservations
//
// One live claim per member per title. A title with copies on the shelf gives
// the member a loan at once; otherwise they queue, and when a copy comes back
// the first queued member is given a HOLD_DAYS window to collect it.

function liveClaim(db, bookId_, memberId_) {
  return db.prepare(`
    SELECT r.*, b.title AS book_title, b.author AS book_author
    FROM reservations r JOIN books b ON b.id = r.book_id
    WHERE r.book_id = ? AND r.member_id = ? AND r.status IN ('QUEUED','READY','ON_LOAN')
  `).get(bookId_, memberId_);
}

const costsCopy = (r) => r.status === 'ON_LOAN' || r.status === 'READY';

// A copy is spent when it is lent or held behind the desk. Whenever one comes
// free, the earliest members in line are given a collection window.
function advanceQueue(db, bookId_) {
  const book = db.prepare('SELECT copies FROM books WHERE id = ?').get(bookId_);
  if (!book) return;
  const spent = db.prepare(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status IN ('READY','ON_LOAN')`).get(bookId_).n;
  let free = book.copies - spent;
  while (free > 0) {
    const next = db.prepare(`
      SELECT id FROM reservations WHERE book_id = ? AND status = 'QUEUED'
      ORDER BY created_at, id LIMIT 1
    `).get(bookId_);
    if (!next) return;
    const at = nowIso();
    db.prepare(`UPDATE reservations SET status = 'READY', expires_at = ?, updated_at = ? WHERE id = ?`)
      .run(iso(Date.now() + days(HOLD_DAYS)), at, next.id);
    free -= 1;
  }
}

// A held copy nobody collected goes to the next member in line.
export function expireHolds(db) {
  const expired = db.prepare(`SELECT id, book_id FROM reservations WHERE status = 'READY' AND expires_at <= ?`).all(nowIso());
  if (expired.length === 0) return 0;
  transaction(db, () => {
    for (const row of expired) {
      db.prepare(`UPDATE reservations SET status = 'RELEASED', expires_at = NULL, updated_at = ? WHERE id = ?`)
        .run(nowIso(), row.id);
      advanceQueue(db, row.book_id);
    }
  });
  return expired.length;
}

export function reserve(db, memberId_, { book_id: bookId_ }) {
  const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId_);
  if (!book) throw notFound('That title is not in the catalog.');
  // A second request for the same title returns the claim already held, so a
  // double click is harmless and the caller always learns where they stand.
  const live = liveClaim(db, bookId_, memberId_);
  if (live) return withPosition(db, getReservation(db, live.id));
  return transaction(db, () => {
    const at = nowIso();
    const next = db.prepare(`SELECT COALESCE(MAX(CAST(substr(id, 4) AS INTEGER)), 0) + 1 AS n FROM reservations`).get().n;
    const id = reservationId(next);
    db.prepare(`INSERT INTO reservations (id, book_id, member_id, status, renewals, created_at, updated_at)
      VALUES (?, ?, ?, 'QUEUED', 0, ?, ?)`).run(id, bookId_, memberId_, at, at);
    // A free copy is handed over at once: the member walks out with the book.
    advanceQueue(db, bookId_);
    const created = getReservation(db, id);
    if (created.status === 'READY') {
      db.prepare(`UPDATE reservations SET status = 'ON_LOAN', expires_at = NULL, due_at = ?, updated_at = ? WHERE id = ?`)
        .run(iso(Date.now() + days(LOAN_DAYS)), at, id);
      advanceQueue(db, bookId_);
    }
    return withPosition(db, getReservation(db, id));
  });
}

export function getReservation(db, id) {
  const row = db.prepare(`${RESERVATION_SELECT} WHERE r.id = ?`).get(id);
  if (!row) throw notFound('That reservation does not exist.');
  return row;
}

// A reservation is only visible to the member who holds it: another member's
// id is indistinguishable from one that does not exist.
export function memberReservation(db, memberId_, id) {
  const row = getReservation(db, id);
  if (row.member_id !== memberId_) throw notFound('That reservation does not exist.');
  return withPosition(db, row);
}

// Position is a place in the line of members waiting, so the first person
// behind a loan is "1st in line". Members reading or collecting a copy are
// not ahead of you; they are the reason you are waiting at all.
function withPosition(db, row) {
  if (row.status !== 'QUEUED') return reservationShape(row);
  const ahead = db.prepare(`
    SELECT COUNT(*) AS n FROM reservations
    WHERE book_id = ? AND status = 'QUEUED'
      AND (created_at < ? OR (created_at = ? AND id < ?))
  `).get(row.book_id, row.created_at, row.created_at, row.id).n;
  return reservationShape({ ...row, position: ahead + 1 });
}

function ownedReservation(db, id, memberId_) {
  const row = getReservation(db, id);
  if (row.member_id !== memberId_) throw notFound('That reservation does not exist.');
  return row;
}

export function collect(db, memberId_, id) {
  return transaction(db, () => {
    const row = ownedReservation(db, id, memberId_);
    if (row.status !== 'READY') throw precondition('This reservation is not ready to collect.');
    if (row.expires_at && row.expires_at <= nowIso()) throw precondition('The collection window has closed. Rejoin the queue to try again.');
    const at = nowIso();
    db.prepare(`UPDATE reservations SET status = 'ON_LOAN', expires_at = NULL, due_at = ?, updated_at = ? WHERE id = ?`)
      .run(iso(Date.now() + days(LOAN_DAYS)), at, id);
    advanceQueue(db, row.book_id);
    return withPosition(db, getReservation(db, id));
  });
}

export function renew(db, memberId_, id) {
  return transaction(db, () => {
    const row = ownedReservation(db, id, memberId_);
    if (row.status !== 'ON_LOAN') throw precondition('Only a loan can be renewed.');
    if (row.due_at <= nowIso()) throw precondition('This loan is overdue and cannot be renewed. Return it at the desk.');
    if (row.renewals >= MAX_RENEWALS) throw precondition(`This loan has used all ${MAX_RENEWALS} renewals.`);
    const waiting = db.prepare(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'QUEUED'`).get(row.book_id).n;
    if (waiting > 0) throw precondition('Another member is waiting for this title, so it cannot be renewed.');
    const at = nowIso();
    const base = row.due_at > at ? Date.parse(row.due_at) : Date.now();
    db.prepare(`UPDATE reservations SET due_at = ?, renewals = renewals + 1, updated_at = ? WHERE id = ?`)
      .run(iso(base + days(LOAN_DAYS)), at, id);
    return withPosition(db, getReservation(db, id));
  });
}

export function returnLoan(db, memberId_, id) {
  return transaction(db, () => {
    const row = ownedReservation(db, id, memberId_);
    if (row.status !== 'ON_LOAN') throw precondition('That copy is not on loan.');
    const at = nowIso();
    db.prepare(`UPDATE reservations SET status = 'RETURNED', due_at = NULL, updated_at = ? WHERE id = ?`).run(at, id);
    advanceQueue(db, row.book_id);
    return withPosition(db, getReservation(db, id));
  });
}

export function cancel(db, memberId_, id) {
  return transaction(db, () => {
    const row = ownedReservation(db, id, memberId_);
    if (row.status !== 'QUEUED' && row.status !== 'READY') {
      throw precondition('Only a wait or a held copy can be cancelled.');
    }
    const at = nowIso();
    db.prepare(`UPDATE reservations SET status = 'RELEASED', expires_at = NULL, updated_at = ? WHERE id = ?`).run(at, id);
    advanceQueue(db, row.book_id);
    return withPosition(db, getReservation(db, id));
  });
}

// The caller's own claims, newest first. This list is small by nature — one
// member's live claim per title — so it is returned whole rather than paged.
export function listReservations(db, memberId_, { status } = {}) {
  const where = ['r.member_id = ?'];
  const params = [memberId_];
  if (status) { where.push('r.status = ?'); params.push(status); }
  const rows = db.prepare(`${RESERVATION_SELECT} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC, r.id DESC`)
    .all(...params);
  return rows.map((r) => withPosition(db, r));
}

// ---------------------------------------------------------------------------
// Reviews

export function listReviews(db, {
  book_id: bookId_, member_id: memberId_, rating, sort, limit, cursor,
} = {}) {
  const where = ['1 = 1'];
  const params = [];
  if (bookId_) { where.push('v.book_id = ?'); params.push(bookId_); }
  if (memberId_) { where.push('v.member_id = ?'); params.push(memberId_); }
  if (rating != null) { where.push('v.rating = ?'); params.push(rating); }
  const { order, descending } = sortPlan({
    rating: { order: ['rating', 'id'], descending: [true, false] },
    create_time: { order: ['created_at', 'id'], descending: [true, false] },
  }, sort);
  const page = readPage(db, {
    inner: `${REVIEW_SELECT} WHERE ${where.join(' AND ')}`,
    params,
    order,
    descending,
    limit,
    cursor,
  });
  return { items: page.items.map(reviewShape), next: page.next };
}

export function getReview(db, id) {
  const row = db.prepare(`${REVIEW_SELECT} WHERE v.id = ?`).get(id);
  if (!row) throw notFound('That review does not exist.');
  return reviewShape(row);
}

// The rating range and body length are the contract's business; here a review
// only needs its text trimmed before it is stored.
const reviewText = (body) => String(body ?? '').trim();

export function createReview(db, memberId_, { book_id: bookId_, rating, body }) {
  const text_ = reviewText(body);
  if (!db.prepare('SELECT 1 FROM books WHERE id = ?').get(bookId_)) throw notFound('That title is not in the catalog.');
  // One review per member per title, so a second POST is the same request
  // again rather than a conflict: it returns the review already written. That
  // keeps a double submit harmless, and keeps the operation's errors to the
  // ones a create declares.
  const existing = db.prepare('SELECT id FROM reviews WHERE book_id = ? AND member_id = ?').get(bookId_, memberId_);
  if (existing) return getReview(db, existing.id);
  return transaction(db, () => {
    const next = db.prepare('SELECT COALESCE(MAX(CAST(substr(id, 4) AS INTEGER)), 0) + 1 AS n FROM reviews').get().n;
    const id = reviewId(next);
    const at = nowIso();
    db.prepare(`INSERT INTO reviews (id, book_id, member_id, rating, body, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, bookId_, memberId_, rating, text_, at, at);
    return getReview(db, id);
  });
}

export function updateReview(db, memberId_, id, { rating, body }) {
  const row = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id);
  if (!row || row.member_id !== memberId_) throw notFound('That review does not exist.');
  db.prepare('UPDATE reviews SET rating = ?, body = ?, updated_at = ? WHERE id = ?')
    .run(rating ?? row.rating, reviewText(body ?? row.body), nowIso(), id);
  return getReview(db, id);
}

export function deleteReview(db, memberId_, id) {
  const row = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id);
  if (!row || row.member_id !== memberId_) throw notFound('That review does not exist.');
  db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
}

