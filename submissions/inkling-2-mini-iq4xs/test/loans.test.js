const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { openDb } = require('../src/db');
const { seedDatabase } = require('../src/seed');
const { startServer, http, getCookie } = require('./helpers');

let server, port, db;

before(async () => {
  db = openDb(':memory:');
  seedDatabase(db, { count: 40 });
  ({ server, port } = await startServer(db));
});

after(async () => {
  server.close();
  db.close();
});

async function member(username, password) {
  const res = await http(port, {
    method: 'POST',
    path: '/register',
    body: new URLSearchParams({ username, email: `${username}@example.com`, password }).toString(),
  });
  return getCookie(res);
}

function singleCopyBook() {
  // Find a book with exactly one copy and use it for the queue flow.
  const row = db.prepare(`SELECT b.id, COUNT(c.id) n FROM books b
    LEFT JOIN copies c ON c.book_id = b.id
    GROUP BY b.id HAVING n = 1 ORDER BY RANDOM() LIMIT 1`).get();
  return row.id;
}

test('reserving a copy puts it on loan and the account page shows it', async () => {
  const cookie = await member('loan_a', 'password-one');
  const book = db.prepare("SELECT b.id FROM books b JOIN copies c ON c.book_id = b.id GROUP BY b.id HAVING MAX(CASE WHEN c.status='available' THEN 1 ELSE 0 END) = 1 ORDER BY b.id LIMIT 1").get();

  // Reserve via HTTP POST
  const res = await http(port, { method: 'POST', path: `/books/${book.id}/reserve`, cookie });
  assert.equal(res.status, 303);

  const account = await http(port, { path: '/account', cookie });
  assert.match(account.text, /On loan/);
  assert.match(account.text, new RegExp(`/books/${book.id}`));

  const loan = db.prepare("SELECT * FROM loans WHERE member_id = (SELECT id FROM members WHERE username = 'loan_a') AND status = 'active'").get();
  assert.ok(loan, 'expected an active loan');
  assert.equal(loan.book_id, book.id);
});

test('a second requester queues; returning promotes the next in line', async () => {
  const bookId = singleCopyBook();
  const cookieA = await member('queue_a', 'password-two');
  const cookieB = await member('queue_b', 'password-two');

  const resA = await http(port, { method: 'POST', path: `/books/${bookId}/reserve`, cookie: cookieA });
  assert.match(resA.headers.get('location') || '', /\/books\/\d+\?m=/);

  // member A holds the copy; member B should join the queue.
  const resB = await http(port, { method: 'POST', path: `/books/${bookId}/reserve`, cookie: cookieB });
  assert.equal(resB.status, 303);
  assert.match(resB.headers.get('location') || '', /queue/i);

  const queuedLoan = db.prepare("SELECT * FROM loans WHERE book_id = ? AND member_id = (SELECT id FROM members WHERE username='queue_b') AND status = 'queued'").get(bookId);
  assert.ok(queuedLoan, 'expected queued loan for B');

  // Now member A returns the copy.
  const activeLoan = db.prepare("SELECT * FROM loans WHERE book_id = ? AND member_id = (SELECT id FROM members WHERE username='queue_a') AND status = 'active'").get(bookId);
  const resReturn = await http(port, { method: 'POST', path: `/loans/${activeLoan.id}/return`, cookie: cookieA });
  assert.equal(resReturn.status, 303);

  // The queued loan should now be active for member B.
  const promoted = db.prepare("SELECT * FROM loans WHERE book_id = ? AND member_id = (SELECT id FROM members WHERE username='queue_b')").get(bookId);
  assert.equal(promoted.status, 'active');
  assert.ok(promoted.copy_id, 'expected a copy assigned after promotion');
});

test('renewal extends the due date', async () => {
  const cookie = await member('renew_a', 'password-three');
  // Pick any book that has an available copy.
  const book = db.prepare("SELECT b.id FROM books b JOIN copies c ON c.book_id = b.id WHERE c.status = 'available' GROUP BY b.id LIMIT 1").get();

  await http(port, { method: 'POST', path: `/books/${book.id}/reserve`, cookie });
  const loan = db.prepare("SELECT * FROM loans WHERE book_id = ? AND member_id = (SELECT id FROM members WHERE username='renew_a') AND status = 'active'").get(book.id);
  assert.ok(loan, 'expected an active loan for renew_a');
  const before = loan.due_at;

  const res = await http(port, { method: 'POST', path: `/loans/${loan.id}/renew`, cookie });
  assert.equal(res.status, 303);
  const after1 = db.prepare('SELECT * FROM loans WHERE id = ?').get(loan.id);
  assert.ok(after1.due_at > before, 'due date should move forward');
  assert.equal(after1.renewals, 1);
});

test('cancelling an active loan returns the copy', async () => {
  const cookie = await member('cancel_a', 'password-four');
  const book = db.prepare("SELECT b.id FROM books b JOIN copies c ON c.book_id = b.id WHERE c.status = 'available' GROUP BY b.id LIMIT 1").get();
  await http(port, { method: 'POST', path: `/books/${book.id}/reserve`, cookie });
  const loan = db.prepare("SELECT * FROM loans WHERE member_id = (SELECT id FROM members WHERE username='cancel_a') AND status = 'active'").get();
  assert.ok(loan, 'expected an active loan');

  const res = await http(port, { method: 'POST', path: `/loans/${loan.id}/cancel`, cookie });
  assert.equal(res.status, 303);
  const after = db.prepare('SELECT * FROM loans WHERE id = ?').get(loan.id);
  assert.equal(after.status, 'returned');
});

test('review is saved and can be edited', async () => {
  const cookie = await member('reviewer_a', 'password-five');
  const book = db.prepare('SELECT id FROM books ORDER BY id LIMIT 1').get();

  const res = await http(port, {
    method: 'POST',
    path: `/books/${book.id}/reviews`,
    cookie,
    body: new URLSearchParams({ rating: '5', body: 'A wonderfully made book.' }).toString(),
  });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location') || '', /\/books\/\d+\?m=/);

  const review = db.prepare("SELECT * FROM reviews WHERE member_id = (SELECT id FROM members WHERE username='reviewer_a') AND book_id = ?").get(book.id);
  assert.ok(review);
  assert.equal(review.rating, 5);

  const res2 = await http(port, {
    method: 'POST',
    path: `/books/${book.id}/reviews`,
    cookie,
    body: new URLSearchParams({ rating: '3', body: 'Updated notes.' }).toString(),
  });
  assert.equal(res2.status, 303);
  const after = db.prepare("SELECT * FROM reviews WHERE member_id = (SELECT id FROM members WHERE username='reviewer_a') AND book_id = ?").get(book.id);
  assert.equal(after.rating, 3);
  assert.equal(after.body, 'Updated notes.');
});
