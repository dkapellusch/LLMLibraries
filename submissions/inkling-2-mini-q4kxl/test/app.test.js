// End-to-end tests against an ephemeral app (temp SQLite, ephemeral port).
// Run: npm test
import { describe, before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openDatabase } from '../src/db.js';
import { createServer } from '../src/app.js';
import { hashPassword } from '../src/auth.js';

let tmpDir, db, server, baseUrl;

const NOW = new Date().toISOString();

function makeClient() {
  const jar = new Map();
  const get = async (path) => {
    const headers = {};
    if (jar.size) headers['cookie'] = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(baseUrl + path, { headers, redirect: 'manual' });
    for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [pair] = sc.split(';');
      const idx = pair.indexOf('=');
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === '') jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, text: await res.text(), headers: res.headers };
  };
  const post = async (path, body) => {
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    if (jar.size) headers['cookie'] = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(baseUrl + path, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : new URLSearchParams(body).toString(),
      redirect: 'manual',
    });
    for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [pair] = sc.split(';');
      const idx = pair.indexOf('=');
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === '') jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  };
  return { get, post, jar };
}

function csrfFrom(html) {
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m && m[1];
}
function hiddenInput(html, name) {
  const m = html.match(new RegExp(`name="${name}" value="([^"]*)"`));
  return m && m[1];
}

async function login(client, email, password, next = '/account') {
  const page = await client.get('/login');
  const csrf = csrfFrom(page.text);
  const res = await client.post('/login', {
    _csrf: csrf,
    email,
    password,
    next,
  });
  return { csrf, res };
}

before(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'athenaeum-test-'));
  db = openDatabase(join(tmpDir, 'test.db'));

  const now = new Date().toISOString();
  const insertLoc = db.prepare(`INSERT INTO locations (name, address, description, created_at) VALUES (?, ?, ?, ?)`);
  const loc1 = Number(insertLoc.run('Test Room', '1 Test Lane', 'A test location.', now).lastInsertRowid);
  const loc2 = Number(insertLoc.run('Test Annex', '2 Test Lane', 'A second test location.', now).lastInsertRowid);

  const insertUser = db.prepare(`INSERT INTO users (username, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)`);
  const aliceId = Number(insertUser.run('alice', 'alice@test.example', hashPassword('alice-pass-123'), 'Alice', now).lastInsertRowid);
  const bobId = Number(insertUser.run('bob', 'bob@test.example', hashPassword('bob-pass-1234'), 'Bob', now).lastInsertRowid);

  const insertBook = db.prepare(`INSERT INTO books (isbn, title, author, year, subject, publisher, pages, edition, condition_note, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const book1 = Number(insertBook.run('9780000000011', 'The Testing Cabinet', 'A. Writer', 1891, 'Poetry', 'Test Press', 200, 'First edition', 'Sound binding.', 'A test book.', now).lastInsertRowid);
  const book2 = Number(insertBook.run('9780000000028', 'A Hidden Atlas', 'B. Mapping', 1902, 'Cartography', 'Test Press', 320, 'Second edition', 'Foxed plates.', 'Another test book.', now).lastInsertRowid);

  const insertCopy = db.prepare(`INSERT INTO copies (book_id, location_id, barcode, status, created_at) VALUES (?, ?, ?, 'in_library', ?)`);
  const copy1 = Number(insertCopy.run(book1, loc1, 'TEST-0001', now).lastInsertRowid);
  const copy2 = Number(insertCopy.run(book1, loc2, 'TEST-0002', now).lastInsertRowid);
  const copy3 = Number(insertCopy.run(book2, loc1, 'TEST-0003', now).lastInsertRowid);

  const insertReview = db.prepare(`INSERT INTO reviews (book_id, user_id, rating, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`);
  insertReview.run(book1, aliceId, 4, 'A fine volume.', now, now);

  globalThis.__fixture = {
    alice: { id: aliceId, email: 'alice@test.example', password: 'alice-pass-123', username: 'alice' },
    bob: { id: bobId, email: 'bob@test.example', password: 'bob-pass-1234', username: 'bob' },
    book1, book2, copy1, copy2, copy3,
    baseUrl: null,
  };

  const { server: srv } = createServer({ db });
  server = srv;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  globalThis.__fixture.baseUrl = baseUrl;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('The Athenaeum', () => {
  test('health endpoint reports books and copies', async () => {
    const res = await fetch(baseUrl + '/healthz');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(data.books >= 2, `books = ${data.books}`);
    assert.ok(data.copies >= 3, `copies = ${data.copies}`);
  });

  test('/account redirects anonymous users to /login', async () => {
    const res = await fetch(baseUrl + '/account', { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.ok((res.headers.get('location') || '').startsWith('/login'));
  });

  test('register + login + account flow', async () => {
    const client = makeClient();
    const page = await client.get('/register');
    const csrf = csrfFrom(page.text);
    assert.ok(csrf, 'register page renders hidden _csrf');

    const res = await client.post('/register', {
      _csrf: csrf,
      display_name: 'New Member',
      username: 'new.member',
      email: 'new.member@test.example',
      password: 'long-enough-password',
    });
    assert.equal(res.status, 302, `register status ${res.status}: ${res.text.slice(0, 200)}`);
    const account = await client.get('/account');
    assert.equal(account.status, 200);
    assert.match(account.text, /New Member/);
    assert.match(account.text, /Welcome back/);
  });

  test('register with a weak password is rejected', async () => {
    const client = makeClient();
    const page = await client.get('/register');
    const csrf = csrfFrom(page.text);
    const res = await client.post('/register', {
      _csrf: csrf,
      display_name: 'Weak Member',
      username: 'weak.member',
      email: 'weak.member@test.example',
      password: 'short',
    });
    assert.equal(res.status, 422);
    assert.match(res.text, /at least 8 characters/i);
  });

  test('login with wrong password is rejected', async () => {
    const client = makeClient();
    const page = await client.get('/login');
    const csrf = csrfFrom(page.text);
    const res = await client.post('/login', {
      _csrf: csrf,
      email: 'alice@test.example',
      password: 'wrong-password',
    });
    assert.equal(res.status, 403);
  });

  test('login + /account; search; book detail', async () => {
    const client = makeClient();
    const { res } = await login(client, 'alice@test.example', 'alice-pass-123');
    assert.equal(res.status, 302);
    const account = await client.get('/account');
    assert.equal(account.status, 200);
    assert.match(account.text, /Alice/);

    const search = await client.get('/search?q=Testing');
    assert.equal(search.status, 200);
    assert.match(search.text, /The Testing Cabinet/);

    const detail = await client.get('/books/1');
    assert.equal(detail.status, 200);
    assert.match(detail.text, /The Testing Cabinet/);
  });

  test('checkout flow: alice checks out a copy; loan and copy status agree', async () => {
    const client = makeClient();
    const { res } = await login(client, 'alice@test.example', 'alice-pass-123');
    assert.equal(res.status, 302);

    const page = await client.get('/books/1');
    const copyId = hiddenInput(page.text, 'copy_id');
    const csrf = csrfFrom(page.text);
    assert.ok(copyId, 'detail page renders a copy_id hidden input');
    assert.ok(csrf);

    const checkout = await client.post('/books/1/checkout', {
      _csrf: csrf,
      copy_id: copyId,
    });
    assert.equal(checkout.status, 302, `checkout status ${checkout.status}: ${checkout.text.slice(0, 200)}`);

    const loan = db.prepare('SELECT * FROM loans WHERE copy_id = ? AND returned_at IS NULL').get(Number(copyId));
    assert.ok(loan, 'loan recorded');
    const copy = db.prepare('SELECT * FROM copies WHERE id = ?').get(Number(copyId));
    assert.equal(copy.status, 'checked_out');

    const account = await client.get('/account');
    assert.match(account.text, /The Testing Cabinet/);

    // Clean up for other tests: return the loan.
    const acct2 = await client.get('/account');
    const returnCsrf = csrfFrom(acct2.text);
    const returnRes = await client.post(`/account/loans/${loan.id}/return`, { _csrf: returnCsrf });
    assert.equal(returnRes.status, 302);
  });

  test('queue flow: alice checks out → bob queues → alice returns → bob claims', async () => {
    const alice = makeClient();
    await login(alice, 'alice@test.example', 'alice-pass-123');
    const page = await alice.get('/books/1');
    const copyId = hiddenInput(page.text, 'copy_id');
    const aliceCsrf = csrfFrom(page.text);
    const checkout = await alice.post('/books/1/checkout', { _csrf: aliceCsrf, copy_id: copyId });
    assert.equal(checkout.status, 302, `checkout failed: ${checkout.text.slice(0, 300)}`);

    const bob = makeClient();
    await login(bob, 'bob@test.example', 'bob-pass-1234');
    const bobDetail = await bob.get('/books/1');
    const bobCsrf = csrfFrom(bobDetail.text.match(/class="copy-row"[\s\S]*?<\/li>/)[0]);
    const reserve = await bob.post('/books/1/reserve', { _csrf: bobCsrf, copy_id: copyId });
    assert.equal(reserve.status, 302);

    // Reservation queued for bob
    const res0 = db.prepare('SELECT * FROM reservations WHERE copy_id = ? AND user_id = ?').get(Number(copyId), globalThis.__fixture.bob.id);
    assert.ok(res0, 'reservation exists');
    assert.equal(res0.status, 'queued');

    // Alice returns the volume; the queue advances.
    const aliceAccount = await alice.get('/account');
    const aliceReturnCsrf = csrfFrom(aliceAccount.text);
    const loan = db.prepare('SELECT * FROM loans WHERE copy_id = ? AND returned_at IS NULL').get(Number(copyId));
    const ret = await alice.post(`/account/loans/${loan.id}/return`, { _csrf: aliceReturnCsrf });
    assert.equal(ret.status, 302);

    const res1 = db.prepare('SELECT * FROM reservations WHERE copy_id = ? AND user_id = ?').get(Number(copyId), globalThis.__fixture.bob.id);
    assert.equal(res1.status, 'ready', 'queue advances on return');

    const bobAccount = await bob.get('/account');
    const readyRow = bobAccount.text.match(/class="reservation-row"[\s\S]*?<\/li>/)[0];
    const bobClaimCsrf = csrfFrom(readyRow);
    const claim = await bob.post(`/reservations/${res1.id}/claim`, { _csrf: bobClaimCsrf });
    assert.equal(claim.status, 302, `claim failed: ${claim.text.slice(0, 200)}`);

    const bobLoan = db.prepare('SELECT * FROM loans WHERE user_id = ? AND copy_id = ? AND returned_at IS NULL').get(globalThis.__fixture.bob.id, Number(copyId));
    assert.ok(bobLoan, 'bob has a loan for the claimed copy');
    const res2 = db.prepare('SELECT * FROM reservations WHERE id = ?').get(res1.id);
    assert.equal(res2.status, 'fulfilled');
  });

  test('review flow: post then update', async () => {
    const client = makeClient();
    await login(client, 'bob@test.example', 'bob-pass-1234');

    const page = await client.get('/books/1');
    const csrf = csrfFrom(page.text);
    const res = await client.post('/books/1/review', {
      _csrf: csrf,
      rating: '5',
      comment: 'A genuinely fine volume.',
    });
    assert.equal(res.status, 302, `review status ${res.status}: ${res.text.slice(0, 200)}`);

    const after = await client.get('/books/1');
    assert.match(after.text, /A genuinely fine volume\./);

    const review = db.prepare('SELECT * FROM reviews WHERE book_id = 1 AND user_id = ?').get(globalThis.__fixture.bob.id);
    assert.equal(review.rating, 5);
    assert.equal(review.comment, 'A genuinely fine volume.');
  });

  test('CSRF: state-changing POST without a token is rejected', async () => {
    const client = makeClient();
    await login(client, 'alice@test.example', 'alice-pass-123');
    const page = await client.get('/books/2');
    const copyId = hiddenInput(page.text, 'copy_id');
    assert.ok(copyId);

    // no _csrf at all
    const res = await fetch(baseUrl + '/books/2/checkout', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'cookie': [...client.jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
      },
      body: `copy_id=${copyId}`,
      redirect: 'manual',
    });
    assert.equal(res.status, 403);

    // stale token
    const res2 = await client.post('/books/2/checkout', { _csrf: 'not-the-token', copy_id: copyId });
    assert.equal(res2.status, 403);
  });

  test('anonymous checkout redirects to /login with next', async () => {
    const client = makeClient();
    const page = await client.get('/login');
    const csrf = csrfFrom(page.text);
    assert.ok(csrf);

    const res = await client.post('/books/1/checkout', { _csrf: csrf, copy_id: '1' });
    assert.equal(res.status, 302);
    assert.ok((res.location || '').startsWith('/login'), `location=${res.location}`);
    assert.match(res.location || '', /next=/);
  });
});
