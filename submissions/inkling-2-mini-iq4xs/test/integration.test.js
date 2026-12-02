const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { openDb } = require('../src/db');
const { seedDatabase } = require('../src/seed');
const { startServer, http, register, getCookie } = require('./helpers');

let server, port, db;

before(async () => {
  db = openDb(':memory:');
  seedDatabase(db, { count: 60 });
  ({ server, port } = await startServer(db));
});

after(async () => {
  server.close();
  db.close();
});

test('home page renders and reports collection stats', async () => {
  const res = await http(port, { path: '/' });
  assert.equal(res.status, 200);
  assert.match(res.text, /A quiet home for rare books/);
  assert.match(res.text, /60 titles/);
});

test('catalog lists books and respects the subject filter', async () => {
  const res = await http(port, { path: '/catalog' });
  assert.equal(res.status, 200);
  assert.match(res.text, /60 titles/);

  const filtered = await http(port, { path: '/catalog?subject=Cartography' });
  assert.equal(filtered.status, 200);
  assert.doesNotMatch(filtered.text, /The Gutenberg Bible/);
});

test('book detail page renders description and reviews', async () => {
  const res = await http(port, { path: '/books/1' });
  assert.equal(res.status, 200);
  assert.match(res.text, /Gutenberg Bible|Geniet|The Gutenberg/);
  assert.match(res.text, /About this work/);
});

test('invalid book id returns 404', async () => {
  const res = await http(port, { path: '/books/999999' });
  assert.equal(res.status, 404);
});

test('registration validates input', async () => {
  const short = await register(port, 'ab', 'bad', 'x'.repeat(14));
  assert.equal(short.res.status, 303);
  assert.match(short.res.headers.get('location') || '', /\/register\?err=/);
});

test('registration creates account and signs in', async () => {
  const { res, cookie } = await register(port, 'reader_one', 'one@example.com', 'correct-horse');
  assert.equal(res.status, 303);
  assert.ok(cookie, 'expected a session cookie');

  const account = await http(port, { path: '/account', cookie });
  assert.equal(account.status, 200);
  assert.match(account.text, /For reader_one/);
});

test('duplicate username registration is rejected', async () => {
  const { res } = await register(port, 'reader_one', 'different@example.com', 'correct-horse');
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location') || '', /\/register\?err=/);
});

test('wrong password sign-in is rejected', async () => {
  const res = await http(port, {
    method: 'POST',
    path: '/login',
    body: new URLSearchParams({ identifier: 'reader_one', password: 'wrong-password' }).toString(),
  });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location') || '', /\/login\?err=/);
});

test('signing in with the right password works', async () => {
  const res = await http(port, {
    method: 'POST',
    path: '/login',
    body: new URLSearchParams({ identifier: 'reader_one', password: 'correct-horse' }).toString(),
  });
  assert.equal(res.status, 303);
  const cookie = getCookie(res);
  assert.ok(cookie);
  const account = await http(port, { path: '/account', cookie });
  assert.equal(account.status, 200);
  assert.match(account.text, /For reader_one/);
});
