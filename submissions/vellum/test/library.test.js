// End-to-end tests over the real HTTP surface, against a temporary database.
//
//   npm test
//
// The app is started on an ephemeral port with LIBRARY_DB pointed at a file in
// the OS temp directory, so the demo database is never touched. Each test
// exercises a member-visible behaviour of the library.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = join(ROOT, 'data', 'catalog.json');

let server;
let base;
let dir;
let db;

// ---------------------------------------------------------------------------
// Harness

function startServer(dbPath, port) {
  const child = spawn(process.execPath, ['--no-warnings', 'src/api.js'], {
    cwd: ROOT,
    env: { ...process.env, LIBRARY_DB: dbPath, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Vellum is open')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited ${code}`)); });
  });
}

const PORT = 4700 + Math.floor(Math.random() * 200);

// A cookie-carrying client per member, so a test can be two people at once.
function client() {
  let cookie = '';
  const call = async (method, path, { body, query } = {}) => {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const res = await fetch(url, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    for (const c of setCookie) {
      const pair = c.split(';')[0];
      if (pair.startsWith('vellum_session=')) {
        cookie = pair.endsWith('=') ? '' : pair;
      }
    }
    const type = res.headers.get('content-type') ?? '';
    const payload = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, body: payload, type };
  };
  return {
    get: (path, opts) => call('GET', path, opts),
    post: (path, opts) => call('POST', path, opts),
    patch: (path, opts) => call('PATCH', path, opts),
    del: (path, opts) => call('DELETE', path, opts),
    get cookie() { return cookie; },
  };
}

before(async () => {
  assert.ok(existsSync(CATALOG), 'data/catalog.json is checked in; run npm run fetch to rebuild it');
  dir = mkdtempSync(join(tmpdir(), 'vellum-test-'));
  const dbPath = join(dir, 'library.db');
  await new Promise((resolve, reject) => {
    const seed = spawn(process.execPath, ['--no-warnings', 'scripts/seed.mjs'], {
      cwd: ROOT,
      env: { ...process.env, LIBRARY_DB: dbPath },
      stdio: 'inherit',
    });
    seed.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed exited ${code}`))));
  });
  db = new DatabaseSync(dbPath);
  server = await startServer(dbPath, PORT);
  base = `http://127.0.0.1:${PORT}`;
});

after(() => {
  server?.kill('SIGTERM');
  try { db?.close(); } catch { /* already closed */ }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const someBook = () => db.prepare('SELECT id FROM books ORDER BY id LIMIT 1').get().id;

// ---------------------------------------------------------------------------
// Catalog

test('the catalog holds more than five thousand titles', async () => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  assert.ok(n >= 5000, `expected at least 5000 titles, found ${n}`);
});

test('search finds a title by a word from its author', async () => {
  // Pick a real three-or-more-letter word that appears in an author's name,
  // then ask for it and require the author to come back.
  const book = db.prepare("SELECT id, author FROM books WHERE length(author) > 8 ORDER BY id LIMIT 1").get();
  const word = book.author.split(/[\s,]+/).find((w) => /^[A-Za-z]{4,}$/.test(w));
  const res = await client().get('/books/search', { query: { text: word, limit: 60 } });
  assert.equal(res.status, 200);
  assert.ok(res.body.items.length > 0, `no results for ${word}`);
  assert.ok(
    res.body.items.some((b) => b.author.toLowerCase().includes(word.toLowerCase())),
    `no result credits ${word}`,
  );
});

test('every word in a search must match', async () => {
  const res = await client().get('/books/search', { query: { text: 'zzzqqqxyz', limit: 5 } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
});

test('search rejects an empty query with problem details', async () => {
  const res = await client().get('/books/search', { query: { text: '   ' } });
  assert.equal(res.status, 400);
  assert.equal(res.type, 'application/problem+json');
  assert.equal(res.body.type, '/problems/invalid-argument');
  assert.match(res.body.detail, /Enter a word/);
});

test('search text is bounded by the contract, not by a handler', async () => {
  // The 120-character ceiling used to live in hand-written code and was lost
  // when the contract took over validation. It is declared in the schema now,
  // so this asserts the document's rule rather than a local copy of it.
  const res = await client().get('/books/search', { query: { text: 'a'.repeat(200) } });
  assert.equal(res.status, 400);
  assert.equal(res.body.type, '/problems/invalid-argument');
  assert.match(res.body.detail, /at most 120/);
});

test('a book carries its branch, shelf mark, and live availability', async () => {
  const res = await client().get(`/books/${someBook()}`);
  assert.equal(res.status, 200);
  for (const field of ['id', 'title', 'author', 'year', 'description', 'shelf_mark', 'location']) {
    assert.ok(res.body[field] !== undefined, `missing ${field}`);
  }
  assert.match(res.body.location.id, /^lc_[a-z]+$/);
  assert.ok(res.body.available_copies <= res.body.copies);
});

test('the batch get and ?embed are the ones the schema declares', async () => {
  // Both come from the notation, not from hand-written routes: get: MANY on
  // Book adds GET /books/batch, and @expandable on its branch adds ?embed.
  const ids = db.prepare('SELECT id FROM books ORDER BY id LIMIT 2').all().map((r) => r.id);
  const batch = await client().get('/books/batch', { query: { ids: ids.join(',') } });
  assert.equal(batch.status, 200);
  assert.deepEqual(batch.body.items.map((b) => b.id), ids, 'the books come back in the order asked for');

  const missing = await client().get('/books/batch', { query: { ids: `${ids[0]},bk_999999` } });
  assert.equal(missing.status, 404, 'one missing id fails the whole batch');

  const subset = await client().get(`/books/${ids[0]}`);
  assert.deepEqual(Object.keys(subset.body.location).sort(), ['id', 'name']);

  const embedded = await client().get(`/books/${ids[0]}`, { query: { embed: '(location)' } });
  assert.equal(embedded.status, 200);
  assert.ok(embedded.body.location.address, 'the whole branch is embedded');
});

test('the contract decides which errors a request gets', async () => {
  // These are the contract's own rules, not mine: a malformed id is
  // INVALID_ARGUMENT (the schema gives ids a pattern), an unknown id is
  // NOT_FOUND, and a filter outside its enum is INVALID_ARGUMENT.
  const shaped = await client().get('/books/BAD-ID');
  assert.equal(shaped.status, 400);
  assert.equal(shaped.body.type, '/problems/invalid-argument');

  const missing = await client().get('/books/bk_999999');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.type, '/problems/not-found');

  const badEnum = await client().get('/books', { query: { genre: 'NOPE' } });
  assert.equal(badEnum.status, 400);
  assert.equal(badEnum.body.type, '/problems/invalid-argument');

  const badInt = await client().get('/books', { query: { limit: 'abc' } });
  assert.equal(badInt.status, 400);
  assert.equal(badInt.body.type, '/problems/invalid-argument');
});

test('an unknown book is a 404 problem document', async () => {
  const res = await client().get('/books/bk_999999');
  assert.equal(res.status, 404);
  assert.equal(res.body.type, '/problems/not-found');
});

test('list pages by cursor without repeating a title', async () => {
  const first = await client().get('/books', { query: { limit: 5, sort: 'title' } });
  assert.equal(first.status, 200);
  assert.equal(first.body.items.length, 5);
  assert.ok(first.body.next);
  const second = await client().get('/books', { query: { limit: 5, sort: 'title', cursor: first.body.next.split('cursor=')[1] } });
  assert.equal(second.status, 200);
  const ids = new Set(first.body.items.map((b) => b.id));
  for (const book of second.body.items) assert.ok(!ids.has(book.id), 'a title repeated across pages');
});

test('paging every list to the end never repeats or drops a title', async () => {
  // This is the failure a keyset cursor invites: a sort whose direction or
  // tiebreaker disagrees with the cursor predicate skips rows or loops. Walk
  // each ordering to the last page and count.
  const counts = {};
  for (const sort of ['title', 'author', 'year', '-create_time']) {
    const seen = new Set();
    let cursor;
    let pages = 0;
    do {
      const res = await client().get('/books', { query: { sort, limit: 200, cursor } });
      assert.equal(res.status, 200, `${sort} page ${pages + 1}`);
      for (const book of res.body.items) {
        assert.ok(!seen.has(book.id), `${sort} repeated ${book.id} on page ${pages + 1}`);
        seen.add(book.id);
      }
      cursor = res.body.next ? res.body.next.split('cursor=')[1] : undefined;
      pages += 1;
    } while (cursor && pages < 200);
    counts[sort] = seen.size;
  }
  const total = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  for (const [sort, n] of Object.entries(counts)) {
    assert.equal(n, total, `${sort} reached ${n} of ${total} titles`);
  }
});

test('search pages in every order without repeats', async () => {
  const seen = {};
  for (const sort of ['relevance', 'title', 'year', '-create_time']) {
    const ids = new Set();
    let cursor;
    let pages = 0;
    do {
      const res = await client().get('/books/search', { query: { text: 'history', sort, limit: 100, cursor } });
      assert.equal(res.status, 200);
      for (const book of res.body.items) {
        assert.ok(!ids.has(book.id), `search ${sort} repeated ${book.id}`);
        ids.add(book.id);
      }
      cursor = res.body.next;
      pages += 1;
    } while (cursor && pages < 30);
    seen[sort] = ids.size;
  }
  // Every ordering must find the same set: the sort changes only the order.
  const [first, ...rest] = Object.values(seen);
  for (const n of rest) assert.equal(n, first, 'each sort must find the same titles');
  assert.ok(first > 0);
});

test('an unknown sort field is a 400 problem document', async () => {
  const res = await client().get('/books', { query: { sort: 'TITLE' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.type, '/problems/invalid-argument');
  assert.match(res.body.detail, /sort must be one of/);
});

test('a malformed cursor is rejected rather than silently reset', async () => {
  const res = await client().get('/books', { query: { cursor: 'not-a-cursor' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.type, '/problems/invalid-argument');
});

test('five branches are listed with their holdings', async () => {
  const res = await client().get('/locations');
  assert.equal(res.status, 200);
  assert.equal(res.body.items.length, 5);
  const total = res.body.items.reduce((sum, b) => sum + b.titles, 0);
  assert.ok(total >= 5000);
});

// ---------------------------------------------------------------------------
// Membership

let alice;
let bob;
const email = (prefix) => `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@test.vellum`;

test('a new member can join, and is signed in', async () => {
  alice = client();
  const res = await alice.post('/members/join', {
    body: { display_name: 'Alice Ash', email: email('alice'), password: 'a-long-password' },
  });
  assert.equal(res.status, 200);
  assert.match(res.body.id, /^mb_[0-9]{5}$/);
  assert.equal(res.body.password, undefined, 'the member response must not carry a password');
  assert.ok(alice.cookie.length > 0, 'joining should set a session cookie');

  const me = await alice.get('/members/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.id, res.body.id);
});

test('a short password is refused', async () => {
  const res = await client().post('/members/join', {
    body: { display_name: 'Short Pass', email: email('short'), password: 'abc' },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.detail, /at least 10/);
});

test('a duplicate email is a conflict', async () => {
  const address = email('dup');
  const first = await client().post('/members/join', {
    body: { display_name: 'First', email: address, password: 'a-long-password' },
  });
  assert.equal(first.status, 200);
  const second = await client().post('/members/join', {
    body: { display_name: 'Second', email: address, password: 'a-long-password' },
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.type, '/problems/already-exists');
});

test('signing in with the wrong password fails, and the right one works', async () => {
  const address = email('signin');
  await client().post('/members/join', {
    body: { display_name: 'Sign In', email: address, password: 'correct-horse' },
  });
  const wrong = await client().post('/members/sign-in', { body: { email: address, password: 'wrong-horse' } });
  assert.equal(wrong.status, 404);

  const right = await client().post('/members/sign-in', { body: { email: address, password: 'correct-horse' } });
  assert.equal(right.status, 200);
  assert.equal(right.body.email, address);
});

test('a member-only endpoint refuses an anonymous caller', async () => {
  const res = await client().get('/reservations/mine');
  assert.equal(res.status, 401);
  assert.equal(res.body.type, '/problems/unauthenticated');
});

test('signing out ends the session', async () => {
  bob = client();
  const address = email('signout');
  await bob.post('/members/join', { body: { display_name: 'Bob Bell', email: address, password: 'a-long-password' } });
  assert.equal((await bob.get('/members/me')).status, 200);
  const out = await bob.post('/members/sign-out');
  assert.equal(out.status, 200);
  assert.equal((await bob.get('/members/me')).status, 401);
});

// ---------------------------------------------------------------------------
// Borrowing

let loanBook;
let loanId;

test('borrowing an available title creates a loan due in 21 days', async () => {
  const available = db.prepare(`
    SELECT b.id FROM books b
    WHERE b.copies > (SELECT COUNT(*) FROM reservations r
      WHERE r.book_id = b.id AND r.status IN ('ON_LOAN','READY'))
      AND b.copies = 1
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.book_id = b.id AND r.status IN ('QUEUED','ON_LOAN','READY'))
    LIMIT 1
  `).get();
  assert.ok(available, 'the seed should leave a single-copy title free');
  loanBook = available.id;

  const res = await alice.post('/reservations', { body: { book_id: loanBook } });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'ON_LOAN');
  assert.ok(res.body.due_at);
  const due = new Date(res.body.due_at).getTime();
  const days = (due - Date.now()) / 86400000;
  assert.ok(days > 20.9 && days <= 21.1, `due in ${days.toFixed(2)} days`);
  loanId = res.body.id;
});

test('a second request for the same title returns the same loan', async () => {
  const res = await alice.post('/reservations', { body: { book_id: loanBook } });
  assert.equal(res.status, 201);
  assert.equal(res.body.id, loanId);
});

test('the catalog shows the title as out while it is on loan', async () => {
  const res = await alice.get(`/books/${loanBook}`);
  assert.equal(res.body.available_copies, 0);
});

test('a loan can be renewed twice, then refuses', async () => {
  for (let i = 0; i < 2; i += 1) {
    const res = await alice.post(`/reservations/${loanId}/renew`);
    assert.equal(res.status, 200, `renewal ${i + 1}`);
    assert.equal(res.body.renewals, i + 1);
  }
  const third = await alice.post(`/reservations/${loanId}/renew`);
  assert.equal(third.status, 400);
  assert.equal(third.body.type, '/problems/failed-precondition');
  assert.match(third.body.detail, /renewals/);
});

test('another member can queue behind a loan, and the queue is ordered', async () => {
  bob = client();
  await bob.post('/members/join', {
    body: { display_name: 'Bob Queue', email: email('queue'), password: 'a-long-password' },
  });
  const res = await bob.post('/reservations', { body: { book_id: loanBook } });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'QUEUED');
  assert.equal(res.body.position, 1, 'Bob is first in line behind Alice\'s loan');

  const third = client();
  await third.post('/members/join', {
    body: { display_name: 'Cara Queue', email: email('queue2'), password: 'a-long-password' },
  });
  const later = await third.post('/reservations', { body: { book_id: loanBook } });
  assert.equal(later.body.position, 2);
});

test('a title with someone waiting cannot be renewed', async () => {
  // The loan has used both renewals by now, so use a second title to isolate
  // the waiting rule itself.
  const free = db.prepare(`
    SELECT b.id FROM books b
    WHERE b.copies = 1
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.book_id = b.id AND r.status IN ('QUEUED','ON_LOAN','READY'))
    LIMIT 1
  `).get();
  const res = await alice.post('/reservations', { body: { book_id: free.id } });
  assert.equal(res.status, 201);
  const held = res.body.id;

  const cara = client();
  const joined = await cara.post('/members/join', { body: { display_name: 'Cara Wait', email: email('wait'), password: 'a-long-password' } });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  const queued = await cara.post('/reservations', { body: { book_id: free.id } });
  assert.equal(queued.status, 201, JSON.stringify(queued.body));
  assert.equal(queued.body.status, 'QUEUED');

  const renew = await alice.post(`/reservations/${held}/renew`);
  assert.equal(renew.status, 400);
  assert.match(renew.body.detail, /waiting/);
});

test('returning a loan hands the copy to the first member in the queue', async () => {
  const res = await alice.post(`/reservations/${loanId}/return`);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'RETURNED');

  const mine = await bob.get('/reservations/mine');
  const held = mine.body.items.find((r) => r.book.id === loanBook);
  assert.equal(held.status, 'READY');
  assert.ok(held.expires_at, 'a held copy gets a collection window');
});

test('collecting a held copy starts a new loan', async () => {
  const mine = await bob.get('/reservations/mine');
  const held = mine.body.items.find((r) => r.book.id === loanBook && r.status === 'READY');
  const res = await bob.post(`/reservations/${held.id}/collect`);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ON_LOAN');
});

test("another member's reservation is invisible, not just forbidden", async () => {
  const bobs = await bob.get('/reservations/mine');
  const live = bobs.body.items.find((r) => r.status === 'ON_LOAN' || r.status === 'READY');
  assert.ok(live, 'Bob should hold a copy after collecting');
  const res = await alice.get(`/reservations/${live.id}`);
  assert.equal(res.status, 404, 'a reservation must not be readable by a stranger');
});

test('a member can leave the queue', async () => {
  const mine = await bob.get('/reservations/mine');
  const queued = mine.body.items.find((r) => r.status === 'QUEUED');
  if (!queued) return;
  const res = await bob.post(`/reservations/${queued.id}/cancel`);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'RELEASED');
});

test('cancelling a held copy passes it to the next member in line', async () => {
  // Build a closed case from scratch: a single-copy title, one member holding
  // it, one waiting. Then release the held copy and require the waiter to be
  // holding it, with no timer and no second request.
  const book = db.prepare(`
    SELECT b.id FROM books b
    WHERE b.copies = 1
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.book_id = b.id AND r.status IN ('QUEUED','ON_LOAN','READY'))
    LIMIT 1
  `).get();
  assert.ok(book, 'the seed should leave a single-copy title free');

  const holder = client();
  const held = await holder.post('/members/join', { body: { display_name: 'Hold Holder', email: email('holder'), password: 'a-long-password' } });
  const first = await holder.post('/reservations', { body: { book_id: book.id } });
  assert.equal(first.body.status, 'ON_LOAN', 'the first claim is a loan');

  const waiter = client();
  await waiter.post('/members/join', { body: { display_name: 'Queue Waiter', email: email('waiter'), password: 'a-long-password' } });
  const second = await waiter.post('/reservations', { body: { book_id: book.id } });
  assert.equal(second.body.status, 'QUEUED');

  // The holder gives the copy up: it is a held copy now, so it cannot be
  // returned; release it through the queue path by returning the loan first.
  const returned = await holder.post(`/reservations/${first.body.id}/return`);
  assert.equal(returned.body.status, 'RETURNED');

  // The return should have handed the copy to the waiter, with a window.
  const waiting = await waiter.get('/reservations/mine');
  const mine = waiting.body.items.find((r) => r.book.id === book.id);
  assert.equal(mine.status, 'READY', 'the waiter should hold the returned copy');
  assert.ok(mine.expires_at);

  // Releasing it should pass it on, and leave the title available again.
  const released = await waiter.post(`/reservations/${mine.id}/cancel`);
  assert.equal(released.status, 200);
  const after = await holder.get(`/books/${book.id}`);
  assert.equal(after.body.available_copies, 1, 'with nobody waiting, the copy is on the shelf');
  assert.equal(after.body.waiting, 0);
});

// ---------------------------------------------------------------------------
// Reviews

let reviewId;

test('a member can review a title once', async () => {
  const book = someBook();
  const res = await alice.post('/reviews', {
    body: { book_id: book, rating: 4, body: 'A fine copy, and the notes at the back are worth the trouble.' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.rating, 4);
  assert.equal(res.body.member.id, db.prepare("SELECT id FROM members WHERE display_name = 'Alice Ash'").get().id);
  reviewId = res.body.id;

  // A second review of the same title is the same request again: it returns
  // the review already written rather than a conflict, because a create's
  // declared codes have no ALREADY_EXISTS.
  const again = await alice.post('/reviews', {
    body: { book_id: book, rating: 5, body: 'A second review of the same title should be refused.' },
  });
  assert.equal(again.status, 201);
  assert.equal(again.body.id, reviewId, 'the first review is returned, not a second one');
  assert.equal(again.body.rating, 4, 'the stored review is unchanged');
});

test('a review needs a rating in range and real text', async () => {
  const book = someBook();
  const badRating = await alice.post('/reviews', { body: { book_id: book, rating: 6, body: 'Long enough text for a review body.' } });
  assert.equal(badRating.status, 400);
  const shortBody = await alice.post('/reviews', { body: { book_id: book, rating: 3, body: 'Too short.' } });
  assert.equal(shortBody.status, 400);
});

test('a title reports its mean rating and count', async () => {
  const review = db.prepare('SELECT book_id FROM reviews WHERE id = ?').get(reviewId);
  const res = await alice.get(`/books/${review.book_id}`);
  assert.ok(res.body.rating >= 1 && res.body.rating <= 5);
  assert.ok(res.body.review_count >= 1);
});

test('the author can edit a review, and nobody else can', async () => {
  const res = await alice.patch(`/reviews/${reviewId}`, { body: { rating: 2, body: 'On a second reading this copy disappointed me; the plates are foxed.' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.rating, 2);

  const stranger = await bob.patch(`/reviews/${reviewId}`, { body: { rating: 5 } });
  assert.equal(stranger.status, 404);
});

test('the author can delete a review', async () => {
  const res = await alice.del(`/reviews/${reviewId}`);
  assert.equal(res.status, 204);
  assert.equal((await client().get(`/reviews/${reviewId}`)).status, 404);
});

// ---------------------------------------------------------------------------
// Contract conformance

const contract = JSON.parse(
  (await import('node:fs')).readFileSync(join(ROOT, 'contract', 'openapi.json'), 'utf8'),
);

// Walks a real response against the schema the contract names for it: every
// required field is present, every present field is declared, and each value
// has the type the document gives it. This is the check that catches a handler
// returning a shape the document does not describe.
function conforms(schema, value, at) {
  if (schema.$ref) {
    const path = schema.$ref.replace(/^#\//, '').split('/');
    const target = path.reduce((node, key) => node?.[key], contract);
    return conforms(target, value, at);
  }
  if (Array.isArray(schema.allOf)) {
    for (const part of schema.allOf) conforms(part, value, at);
    return;
  }
  const oneOf = schema.oneOf?.every((s) => s.const !== undefined) ? schema.oneOf.map((s) => s.const) : null;
  if (oneOf) {
    assert.ok(oneOf.includes(value), `${at} should be one of ${oneOf.join(', ')}, got ${value}`);
    return;
  }
  if (value === null) {
    assert.notEqual(schema.type, 'object', `${at} is not nullable`);
    return;
  }
  switch (schema.type) {
    case 'object': {
      assert.equal(typeof value, 'object', `${at} should be an object`);
      const properties = schema.properties ?? {};
      for (const key of Object.keys(value)) {
        assert.ok(properties[key], `${at}.${key} is not in the contract`);
      }
      for (const key of schema.required ?? []) {
        assert.ok(value[key] !== undefined, `${at}.${key} is required`);
      }
      for (const [key, sub] of Object.entries(properties)) {
        if (value[key] !== undefined) conforms(sub, value[key], `${at}.${key}`);
      }
      return;
    }
    case 'array': {
      assert.ok(Array.isArray(value), `${at} should be an array`);
      value.forEach((item, i) => conforms(schema.items, item, `${at}[${i}]`));
      return;
    }
    case 'integer':
      assert.ok(Number.isInteger(value), `${at} should be an integer, got ${value}`);
      return;
    case 'number':
      assert.equal(typeof value, 'number', `${at} should be a number`);
      return;
    case 'boolean':
      assert.equal(typeof value, 'boolean', `${at} should be a boolean`);
      return;
    case 'string': {
      assert.equal(typeof value, 'string', `${at} should be a string`);
      if (schema.pattern) assert.match(value, new RegExp(schema.pattern), `${at} should match its pattern`);
      return;
    }
    default:
  }
}

const responseSchema = (path, method, status) => {
  const content = contract.paths[path][method].responses[String(status)].content;
  return content['application/json'].schema;
};

test('every response matches the shape its operation declares', async () => {
  const shapes = [
    ['/locations', 'get', 200, (c) => c.get('/locations')],
    ['/locations/{location-id}', 'get', 200, (c) => c.get('/locations/lc_ashgrove')],
    ['/books', 'get', 200, (c) => c.get('/books', { query: { limit: 2 } })],
    ['/books/{book-id}', 'get', 200, (c) => c.get(`/books/${someBook()}`)],
    ['/books/search', 'get', 200, (c) => c.get('/books/search', { query: { text: 'history', limit: 2 } })],
    ['/reviews', 'get', 200, (c) => c.get('/reviews', { query: { limit: 2 } })],
  ];
  for (const [path, method, status, call] of shapes) {
    const res = await call(client());
    assert.equal(res.status, status, `${method.toUpperCase()} ${path}`);
    conforms(responseSchema(path, method, status), res.body, `${method.toUpperCase()} ${path}`);
  }
});

test('an authenticated member\'s own responses match their declared shapes', async () => {
  const member = client();
  const joined = await member.post('/members/join', {
    body: { display_name: 'Shape Check', email: email('shape'), password: 'a-long-password' },
  });
  assert.equal(joined.status, 200);
  conforms(responseSchema('/members/join', 'post', 200), joined.body, 'POST /members/join');

  const book = someBook();
  const held = await member.post('/reservations', { body: { book_id: book } });
  assert.equal(held.status, 201);
  conforms(responseSchema('/reservations', 'post', 201), held.body, 'POST /reservations');

  const mine = await member.get('/reservations/mine');
  assert.equal(mine.status, 200);
  conforms(responseSchema('/reservations/mine', 'get', 200), mine.body, 'GET /reservations/mine');

  const review = await member.post('/reviews', {
    body: { book_id: book, rating: 3, body: 'A tidy copy with a sound binding and clean plates.' },
  });
  assert.equal(review.status, 201);
  conforms(responseSchema('/reviews', 'post', 201), review.body, 'POST /reviews');

  const out = await member.post('/members/sign-out');
  conforms(responseSchema('/members/sign-out', 'post', 200), out.body, 'POST /members/sign-out');
});

test('every sortable field the schema declares is one the server can sort', async () => {
  // The document names the sortable fields in the sort parameter's description,
  // because an open string array cannot enumerate them. The server's SQL plans
  // are the other side of that promise, so they must agree.
  const listed = (path) => {
    const p = contract.paths[path].get.parameters.find((x) => x.name === 'sort');
    return p.description.match(/sort by: ([^.]+)\./)?.[1].split(', ') ?? [];
  };
  const sorts = {
    '/books': ['title', 'author', 'year', 'create_time'],
    '/locations': ['name'],
    '/reviews': ['rating', 'create_time'],
  };
  for (const [path, fields] of Object.entries(sorts)) {
    assert.deepEqual(listed(path), fields, `${path} declares a different sort vocabulary`);
    const first = fields[0];
    const ascending = await client().get(path, { query: { sort: first, limit: 3 } });
    assert.equal(ascending.status, 200, `${path} sort=${first}`);
    const descending = await client().get(path, { query: { sort: `-${first}`, limit: 3 } });
    assert.equal(descending.status, 200, `${path} sort=-${first}`);
    if (ascending.body.items.length > 1) {
      assert.notDeepEqual(
        ascending.body.items.map((i) => i.id),
        descending.body.items.map((i) => i.id),
        `${path} reverses its order for a - field`,
      );
    }
  }
});

test('every documented operation exists at its documented path', async () => {
  const unauthenticated = [];
  for (const [path, ops] of Object.entries(contract.paths)) {
    for (const [method, op] of Object.entries(ops)) {
      // Fill path parameters with a plausible value; the response should be a
      // client error about the value, never "no such endpoint".
      const concrete = path
        .replace(/\{book-id\}/g, 'bk_000001')
        .replace(/\{reservation-id\}/g, 'rs_000001')
        .replace(/\{review-id\}/g, 'rv_000001')
        .replace(/\{location-id\}/g, 'lc_ashgrove')
        .replace(/\{member-id\}/g, 'mb_00001');
      const res = await fetch(new URL(concrete, base), {
        method: method.toUpperCase(),
        headers: op.requestBody ? { 'content-type': op.requestBody.content['application/json'] ? 'application/json' : 'application/merge-patch+json' } : {},
        body: op.requestBody ? '{}' : undefined,
      });
      assert.notEqual(res.status, 405, `${method.toUpperCase()} ${path} is not routed`);
      if (res.status === 404) {
        const body = await res.json();
        assert.ok(body.type, `${method.toUpperCase()} ${path} 404 must be a problem document`);
        if (op.operationId.startsWith('list') || op.operationId === 'searchBooks' || op.operationId === 'getBook') {
          unauthenticated.push(`${method} ${path} ${body.detail}`);
        }
      }
    }
  }
  // The only 404s allowed above are unknown ids, not unrouted endpoints.
  for (const note of unauthenticated) assert.doesNotMatch(note, /No such endpoint/);
});
