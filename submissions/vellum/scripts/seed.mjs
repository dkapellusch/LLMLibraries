// Seeds data/library.db from the checked-in catalog snapshot.
//
//   node scripts/seed.mjs [--force]
//
// The snapshot (data/catalog.json) holds real catalog records from the Internet
// Archive. Everything else here is demo scaffolding: five branches, a few dozen
// members, their loans and queues, and reviews, so every screen has something
// true to show on first run.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, transaction, hashPassword } from '../src/db.js';
import { LOCATION_IDS, bookId, memberId } from '../src/ids.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = join(ROOT, 'data', 'catalog.json');
const DB_PATH = process.env.LIBRARY_DB ?? join(ROOT, 'data', 'library.db');
const FORCE = process.argv.includes('--force');

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();

const LOCATIONS = [
  {
    id: LOCATION_IDS[0], name: 'Ashgrove',
    address: '14 Ashgrove Lane, Edinburgh EH3 7LR',
    hours: 'Tuesday to Saturday, 10:00 – 18:00',
  },
  {
    id: LOCATION_IDS[1], name: 'Harbour',
    address: '2 Old Pier Road, Bristol BS1 4RN',
    hours: 'Monday to Friday, 09:00 – 17:00',
  },
  {
    id: LOCATION_IDS[2], name: 'Meridian',
    address: '88 Meridian Square, London EC1V 2NX',
    hours: 'Wednesday to Sunday, 11:00 – 19:00',
  },
  {
    id: LOCATION_IDS[3], name: 'Quarry',
    address: 'The Quarry, Bath BA2 6QP',
    hours: 'Thursday to Saturday, 10:00 – 16:00',
  },
  {
    id: LOCATION_IDS[4], name: 'Willow',
    address: '9 Willow Court, Oxford OX1 3QT',
    hours: 'Monday to Saturday, 10:00 – 17:00',
  },
];

const MEMBERS = [
  ['Eleanor Vane', 'eleanor@vellum.test'],
  ['Marchmont Reid', 'marchmont@vellum.test'],
  ['Ines Calder', 'ines@vellum.test'],
  ['Thomas Aldworth', 'thomas@vellum.test'],
  ['Priya Raghavan', 'priya@vellum.test'],
  ['Jonah Bell', 'jonah@vellum.test'],
  ['Beatrix Loam', 'beatrix@vellum.test'],
  ['Hugh Merrivale', 'hugh@vellum.test'],
  ['Saoirse Dunne', 'saoirse@vellum.test'],
  ['Aurelio Fontana', 'aurelio@vellum.test'],
  ['Nell Ashcroft', 'nell@vellum.test'],
  ['Cormac Wren', 'cormac@vellum.test'],
];
const DEMO_PASSWORD = 'rare-books';

const REVIEW_BODIES = [
  'A copy with real presence on the desk. The type sits well and the marginalia are worth the visit alone; I read the final third twice.',
  'The binding is plainer than the catalog suggests, but the text is clean and the paper has held up better than most of its decade.',
  'What a strange, generous book. It argues with itself for two hundred pages and arrives somewhere I did not expect.',
  'I came for the plates and stayed for the prose. The description undersells how funny parts of it are.',
  'Dense going, and the footnotes assume more Latin than I have. Still, the passages on the household are unmatched.',
  'A quiet one. Nothing happens for a hundred pages and then everything does, all at once, in a single paragraph.',
  'The catalog entry does not mention that this is the second issue. Worth noting for anyone comparing copies at the desk.',
  'Read it across three evenings in the Willow reading room. The last chapter is the best thing I have read this year.',
  'Uneven, but the good parts are very good. The middle section could lose a third of its length without losing anything else.',
  'Exactly the book the description promises: patient, exact, and much less solemn than its reputation suggests.',
  'A beautiful object as much as a text. The woodcuts alone justify the trip to the Quarry.',
  'I expected antiquarian tedium and found a voice I keep quoting. The introduction is worth the whole volume.',
];

// ---------------------------------------------------------------------------
// Deterministic analysis of a record's shelf details.

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const rng = (seed) => {
  let x = seed || 1;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
};

// A shelf mark that reads like a real one: category, then a running number.
function shelfMark(genre, n) {
  const prefixes = {
    FICTION: 'F', POETRY: 'P', HISTORY: 'H', PHILOSOPHY: 'PH',
    SCIENCE: 'S', TRAVEL: 'T', BIOGRAPHY: 'B', DRAMA: 'D',
  };
  return `${prefixes[genre] ?? 'X'} ${String(n).padStart(3, '0')}.${String((n % 9) + 1)}`;
}

const SOURCE = 'https://archive.org/details/';

async function seed(db) {
  const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
  const createdAt = iso(now - 90 * DAY);

  transaction(db, () => {
    for (const loc of LOCATIONS) {
      db.prepare(`INSERT INTO locations (id, name, address, hours, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(loc.id, loc.name, loc.address, loc.hours, createdAt);
    }

    const shelfCounters = Object.fromEntries(LOCATION_IDS.map((id) => [id, 0]));

    // Accession order is a curation choice, not a data artifact: the most
    // legible records (a Latin-script title, a named author, a description
    // that reads as prose) are given the most recent dates, so "recently
    // accessioned" shows the catalog at its best.
    const scored = catalog.map((record) => ({
      record,
      score:
        (/^[\x20-\x7F\u00C0-\u024F\u2018\u2019\u201C\u201D\u2013\u2014'’‘“”-]/.test(record.title) ? 3 : 0)
        + (record.author && !/^(anonymous|various)$/i.test(record.author) ? 3 : 0)
        + Math.min(4, Math.floor((record.description?.length ?? 0) / 220))
        + (/[\[\]{}|#]|\b(v\d+n\d+|vol\.?\s*\d+|number\s+\d+)\b/i.test(record.title) ? -6 : 0),
    }));
    scored.sort((a, b) => b.score - a.score);
    const acquired = new Map(scored.map((entry, rank) => [entry.record, rank]));

    catalog.forEach((record, index) => {
      const n = index + 1;
      const random = rng(hash(record.id));
      const location = LOCATION_IDS[Math.floor(random() * LOCATION_IDS.length)];
      shelfCounters[location] += 1;
      const copies = 1 + Math.floor(random() * 3);
      // The best records are the most recent arrivals; the rest spread back
      // across forty years of buying.
      const rank = acquired.get(record) ?? catalog.length;
      const share = rank / catalog.length;
      const yearsAgo = share < 0.16
        ? share * 4
        : 0.64 + Math.pow(share, 1.4) * 40;
      const accessed = now - Math.floor(yearsAgo * 365) * DAY - Math.floor(random() * 20 * DAY);
      db.prepare(`INSERT INTO books (id, title, author, year, publisher, language, description,
          genre, location_id, shelf_mark, copies, source_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          bookId(n),
          record.title,
          record.author || 'Anonymous',
          record.year,
          record.publisher || null,
          record.language || 'English',
          record.description,
          record.genre,
          location,
          shelfMark(record.genre, shelfCounters[location]),
          copies,
          record.id ? `${SOURCE}${record.id}` : null,
          iso(accessed),
          iso(accessed),
        );
    });

    const hashOf = hashPassword(DEMO_PASSWORD);
    MEMBERS.forEach(([name, email], index) => {
      const joined = iso(now - (400 - index * 17) * DAY);
      const id = memberId(index + 1);
      db.prepare(`INSERT INTO members (id, display_name, email, password_hash, joined_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(id, name, email, hashOf, joined.slice(0, 10), joined, joined);
    });
  });

  seedCirculation(db);
  seedReviews(db);
}

// A working library on first run: loans, held copies, queues, and returned
// loans, spread across members and titles.
function seedCirculation(db) {
  const bookTotal = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  const memberTotal = db.prepare('SELECT COUNT(*) AS n FROM members').get().n;
  const pick = rng(20260101);
  const iso2 = (ms) => new Date(ms).toISOString();

  let reservationSeq = 0;
  const nextReservationId = (n) => `rs_${String(n).padStart(6, '0')}`;

  transaction(db, () => {
    // Each member borrows a handful of titles; some are overdue-adjacent, some
    // have used a renewal, and a few have queued members behind them.
    for (let m = 1; m <= memberTotal; m += 1) {
      const loans = m <= 6 ? 2 : 1;
      for (let k = 0; k < loans; k += 1) {
        const bookNumber = 1 + Math.floor(pick() * bookTotal);
        const id = bookId(bookNumber);
        const book = db.prepare('SELECT copies FROM books WHERE id = ?').get(id);
        const live = db.prepare(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status IN ('ON_LOAN','READY')`).get(id).n;
        if (!book || live >= book.copies) continue;

        const started = now - Math.floor(pick() * 26) * DAY;
        reservationSeq += 1;
        db.prepare(`INSERT INTO reservations (id, book_id, member_id, status, renewals, due_at, created_at, updated_at)
          VALUES (?, ?, ?, 'ON_LOAN', ?, ?, ?, ?)`)
          .run(nextReservationId(reservationSeq), id, memberId(m), pick() < 0.25 ? 1 : 0,
            iso2(started + 21 * DAY), iso2(started), iso2(started));
      }
    }

    // Three copies held behind the desks, waiting to be collected.
    const held = db.prepare(`
      SELECT b.id, b.copies FROM books b
      WHERE b.copies > (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id AND r.status IN ('ON_LOAN','READY'))
      ORDER BY b.created_at DESC LIMIT 3
    `).all();
    held.forEach((book, index) => {
      const member = memberId(((index + 3) % memberTotal) + 1);
      const at = now - 12 * 60 * 60 * 1000;
      reservationSeq += 1;
      db.prepare(`INSERT INTO reservations (id, book_id, member_id, status, renewals, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, 'READY', 0, ?, ?, ?)`)
        .run(nextReservationId(reservationSeq), book.id, member, iso2(at + 4 * DAY), iso2(at), iso2(at));
    });

    // Queues: a title with every copy out and two or three members waiting.
    const busy = db.prepare(`
      SELECT b.id, COUNT(r.id) AS out FROM books b
      JOIN reservations r ON r.book_id = b.id AND r.status = 'ON_LOAN'
      GROUP BY b.id HAVING out >= 1
      ORDER BY out DESC LIMIT 6
    `).all();
    busy.forEach((book, index) => {
      const waiting = 2 + (index % 2);
      for (let i = 0; i < waiting; i += 1) {
        const member = memberId(((index * 2 + i) % memberTotal) + 1);
        const exists = db.prepare(`SELECT 1 FROM reservations WHERE book_id = ? AND member_id = ?`).get(book.id, member);
        if (exists) continue;
        const at = now - (i + 1) * DAY;
        reservationSeq += 1;
        db.prepare(`INSERT INTO reservations (id, book_id, member_id, status, renewals, created_at, updated_at)
          VALUES (?, ?, ?, 'QUEUED', 0, ?, ?)`)
          .run(nextReservationId(reservationSeq), book.id, member, iso2(at), iso2(at));
      }
    });

    // A short loan history, so the catalog looks lived in rather than new.
    for (let i = 0; i < 40; i += 1) {
      const bookNumber = 1 + Math.floor(pick() * bookTotal);
      const member = memberId(1 + Math.floor(pick() * memberTotal));
      const ended = now - (30 + Math.floor(pick() * 300)) * DAY;
      const started = ended - 18 * DAY;
      reservationSeq += 1;
      const book = db.prepare('SELECT 1 FROM books WHERE id = ?').get(bookId(bookNumber));
      if (!book) continue;
      db.prepare(`INSERT INTO reservations (id, book_id, member_id, status, renewals, created_at, updated_at)
        VALUES (?, ?, ?, 'RETURNED', ?, ?, ?)`)
        .run(nextReservationId(reservationSeq), bookId(bookNumber), member,
          Math.floor(pick() * 2), iso2(started), iso2(ended));
    }
  });
}

function seedReviews(db) {
  const pick = rng(77123);
  const books = db.prepare('SELECT id FROM books ORDER BY id LIMIT 420').all();
  const members = db.prepare('SELECT id FROM members ORDER BY id').all();

  transaction(db, () => {
    let n = 0;
    books.forEach((book) => {
      const count = pick() < 0.45 ? 2 + Math.floor(pick() * 2) : pick() < 0.5 ? 1 : 0;
      const used = new Set();
      for (let i = 0; i < count; i += 1) {
        const member = members[Math.floor(pick() * members.length)].id;
        if (used.has(member)) continue;
        used.add(member);
        n += 1;
        const at = now - (7 + Math.floor(pick() * 300)) * DAY;
        db.prepare(`INSERT INTO reviews (id, book_id, member_id, rating, body, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(`rv_${String(n).padStart(6, '0')}`, book.id, member,
            3 + Math.round(pick() * 2), REVIEW_BODIES[n % REVIEW_BODIES.length],
            iso(at), iso(at));
      }
    });
  });
}

// ---------------------------------------------------------------------------

function main() {
  if (FORCE && existsSync(DB_PATH)) {
    rmSync(DB_PATH, { force: true });
    rmSync(`${DB_PATH}-wal`, { force: true });
    rmSync(`${DB_PATH}-shm`, { force: true });
  }
  const db = openDatabase(DB_PATH);
  const seeded = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  if (seeded > 0) {
    process.stderr.write(`database already holds ${seeded} titles; run with --force to reseed\n`);
    return;
  }
  if (!existsSync(CATALOG)) {
    process.stderr.write(`missing ${CATALOG}; run node scripts/fetch-catalog.mjs first\n`);
    process.exitCode = 1;
    return;
  }
  seed(db);
  const books = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  const reviews = db.prepare('SELECT COUNT(*) AS n FROM reviews').get().n;
  process.stderr.write(`seeded ${books} titles and ${reviews} reviews into ${DB_PATH}\n`);
}

main();
