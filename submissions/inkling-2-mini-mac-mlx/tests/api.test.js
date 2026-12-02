import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 8899;
let server;
let cookie;

function req(pathname, { method = 'GET', body, headers = {} } = {}) {
  return fetch(`http://127.0.0.1:${PORT}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (res) => ({
    status: res.status,
    json: await res.json().catch(() => null),
    setCookie: res.headers.get('set-cookie'),
  }));
}

before(async () => {
  const tmp = path.join(os.tmpdir(), `reading-list-test-${Date.now()}.db`);
  process.env.LIBRARY_DB = tmp;
  process.env.PORT = String(PORT);
  server = spawn('node', ['server.js'], { env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => process.stderr.write(d));
  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('server did not start')), 60000);
    server.stdout.on('data', (d) => { if (d.toString().includes('Serving')) { clearTimeout(to); resolve(); } });
  });
});

after(() => { if (server) server.kill(); });

test('registers, logs in, and resolves /api/me', async () => {
  const res = await req('/api/register', { method: 'POST', body: { email: 'reader@test.example', name: 'Test Reader', password: 'password-123' } });
  assert.equal(res.status, 200);
  assert.equal(res.json.member.name, 'Test Reader');
  cookie = (res.setCookie || '').split(';')[0];
  const me = await req('/api/me');
  assert.equal(me.json.member.email, 'reader@test.example');
});

test('rejects bad registration', async () => {
  const res = await req('/api/register', { method: 'POST', body: { email: 'nope', name: 'X', password: 'short' } });
  assert.equal(res.status, 400);
});

test('logs out', async () => {
  const res = await req('/api/logout', { method: 'POST' });
  assert.equal(res.status, 200);
  cookie = null;
  const me = await req('/api/me');
  assert.equal(me.json.member, null);
});

test('logs in, then searches and browses', async () => {
  const res = await req('/api/login', { method: 'POST', body: { email: 'reader@test.example', password: 'password-123' } });
  assert.equal(res.status, 200);
  cookie = (res.setCookie || '').split(';')[0];
  const list = await req('/api/books?q=the&page=1&pageSize=5');
  assert.equal(list.status, 200);
  assert.equal(list.json.books.length, 5);
  assert.ok(list.json.total > 1000);
  const detail = await req(`/api/books/${list.json.books[0].id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.json.book.title.length > 0);
  assert.ok(detail.json.book.cover.startsWith('data:image/svg+xml'));
});

test('reserves, queues, returns, and promotes the queue', async () => {
  // find a copy-limited book
  let bookId = null;
  for (let page = 1; page <= 20 && bookId === null; page++) {
    const list = await req(`/api/books?page=${page}&pageSize=20`);
    const one = list.json.books.find((b) => b.copies === 1);
    if (one) bookId = one.id;
  }
  assert.ok(bookId, 'expected to find a single-copy book');

  const r1 = await req(`/api/books/${bookId}/reserve`, { method: 'POST' });
  assert.equal(r1.status, 201);
  assert.equal(r1.json.status, 'reserved');

  // second user attempts to reserve the only copy
  const other = await req('/api/register', { method: 'POST', body: { email: 'second@test.example', name: 'Second', password: 'password-123' } });
  const otherCookie = (other.setCookie || '').split(';')[0];
  const myCookie = cookie;
  cookie = otherCookie;
  const r2 = await req(`/api/books/${bookId}/reserve`, { method: 'POST' });
  assert.equal(r2.status, 201);
  assert.equal(r2.json.status, 'queued');
  const qPos = r2.json.queuePosition;
  assert.equal(qPos, 1);

  // back to the first member; return the book
  cookie = myCookie;
  const ret = await req(`/api/reservations/${r1.json.id}/return`, { method: 'POST' });
  assert.equal(ret.status, 200);

  // second member now sees the promotion
  cookie = otherCookie;
  const detail = await req(`/api/books/${bookId}`);
  assert.ok(detail.json.book.activeReservation, 'queue should promote to reserved');
  assert.equal(detail.json.book.activeReservation.status, undefined); // shape check: holds {id,dueDate}
  assert.ok(detail.json.book.activeReservation.dueDate);

  // renewal works
  const renew = await req(`/api/reservations/${detail.json.book.activeReservation.id}/renew`, { method: 'POST' });
  assert.equal(renew.status, 200);
  assert.ok(renew.json.dueDate);

  // cleanup
  await req(`/api/reservations/${detail.json.book.activeReservation.id}/return`, { method: 'POST' });
});

test('adds and updates reviews', async () => {
  const list = await req('/api/books?page=1&pageSize=1');
  const bookId = list.json.books[0].id;
  const bad = await req(`/api/books/${bookId}/reviews`, { method: 'POST', body: { rating: 9, body: 'too high' } });
  assert.equal(bad.status, 400);
  const ok = await req(`/api/books/${bookId}/reviews`, { method: 'POST', body: { rating: 5, body: 'A quiet, rewarding volume.' } });
  assert.equal(ok.status, 201);
  const detail = await req(`/api/books/${bookId}`);
  const mine = detail.json.reviews.find((r) => r.mine);
  assert.equal(mine.rating, 5);
});
