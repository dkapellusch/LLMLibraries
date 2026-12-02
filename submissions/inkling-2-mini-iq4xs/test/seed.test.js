const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { openDb } = require('../src/db');
const { seedDatabase } = require('../src/seed');
const { hashPassword, verifyPassword } = require('../src/auth');

test('seedDatabase is idempotent: second run throws', () => {
  const db = openDb(':memory:');
  seedDatabase(db, { count: 60 });
  assert.throws(() => seedDatabase(db, { count: 20 }), /already contains/);
});

test('seed produces books, copies, locations, members and reviews', () => {
  const db = openDb(':memory:');
  seedDatabase(db, { count: 60 });

  const books = db.prepare('SELECT COUNT(*) n FROM books').get().n;
  assert.equal(books, 60);

  const locations = db.prepare('SELECT COUNT(*) n FROM locations').get().n;
  assert.equal(locations, 4);

  const copies = db.prepare('SELECT COUNT(*) n FROM copies').get().n;
  assert.ok(copies >= 60, 'expected at least one copy per book');

  const members = db.prepare('SELECT COUNT(*) n FROM members').get().n;
  assert.equal(members, 3);

  const reviews = db.prepare('SELECT COUNT(*) n FROM reviews').get().n;
  assert.ok(reviews > 0, 'expected seeded reviews');

  const sample = db.prepare('SELECT * FROM books LIMIT 1').get();
  assert.ok(sample.title.length > 0);
  assert.ok(sample.author.length > 0);
  assert.ok(sample.subject.length > 0);
  assert.ok(sample.description.length > 10);
  db.close();
});

test('every copy belongs to a real book and location', () => {
  const db = openDb(':memory:');
  seedDatabase(db, { count: 60 });
  const bad = db.prepare(`
    SELECT COUNT(*) n FROM copies c
    LEFT JOIN books b ON b.id = c.book_id
    LEFT JOIN locations l ON l.id = c.location_id
    WHERE b.id IS NULL OR l.id IS NULL`).get().n;
  assert.equal(bad, 0);
  db.close();
});

test('password hashing is one-way and verifies correctly', () => {
  const stored = hashPassword('super-secret');
  assert.notEqual(stored, 'super-secret');
  assert.ok(verifyPassword('super-secret', stored));
  assert.equal(verifyPassword('wrong-secret', stored), false);
  assert.equal(verifyPassword('super-secret', 'not-a-hash'), false);
});
