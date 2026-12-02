#!/usr/bin/env node
// Deterministic seed: locations, members, books, copies, loans, reservations, reviews.
// Usage:
//   node src/seed.js           — seed only if the catalog is empty
//   node src/seed.js --force   — wipe and re-seed everything
import { openDatabase } from './db.js';
import { hashPassword } from './auth.js';
import {
  mulberry32,
  generateCatalog,
  buildCopies,
  LOCATION_DEFS,
  MEMBER_DEFS,
  REVIEW_COMMENTS,
  intInRange,
  pick,
} from './lib/data.js';

const force = process.argv.includes('--force');
const dbPath = process.env.ATHENAEUM_DB || 'data/catalog.db';
const TARGET_BOOKS = 5200;
const NOW = new Date();

const db = openDatabase(dbPath);

function existingBooks() {
  return db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
}

if (existingBooks() > 0 && !force) {
  console.error(`The catalog already contains ${existingBooks()} books.`);
  console.error('To wipe and re-seed, run: npm run seed:force');
  process.exit(1);
}

if (force) {
  console.log('Wiping existing data…');
  db.exec(`
    DELETE FROM reviews;
    DELETE FROM reservations;
    DELETE FROM loans;
    DELETE FROM copies;
    DELETE FROM books;
    DELETE FROM sessions;
    DELETE FROM users;
    DELETE FROM locations;
  `);
}

const rng = mulberry32(1892);        // catalog generation (books + copies)
const houseRng = mulberry32(77777);  // loans / reservations / reviews

let insertedBooks = 0;

// 1. Locations ----------------------------------------------------------------
for (const loc of LOCATION_DEFS) {
  db.prepare(`INSERT INTO locations (name, address, description, created_at) VALUES (?, ?, ?, ?)`).run(
    loc.name, loc.address, loc.description, NOW.toISOString()
  );
}
console.log(`Seeded ${LOCATION_DEFS.length} locations.`);

// 2. Members ------------------------------------------------------------------
const members = [];
for (const m of MEMBER_DEFS) {
  const r = db.prepare(`INSERT INTO users (username, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    m.username, m.email, hashPassword(m.password), m.display_name, NOW.toISOString()
  );
  members.push({ ...m, id: Number(r.lastInsertRowid) });
}
console.log(`Seeded ${members.length} members.`);

// 3. Books --------------------------------------------------------------------
const books = generateCatalog(rng, { targetBooks: TARGET_BOOKS });
const insertBook = db.prepare(`INSERT INTO books (isbn, title, author, year, subject, publisher, pages, edition, condition_note, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
db.exec('BEGIN');
for (const b of books) {
  const r = insertBook.run(
    b.isbn, b.title, b.author, b.year, b.subject, b.publisher, b.pages,
    b.edition, b.condition_note, b.description, NOW.toISOString()
  );
  b.id = Number(r.lastInsertRowid);
  insertedBooks++;
}
db.exec('COMMIT');
console.log(`Seeded ${insertedBooks} books.`);

// 4. Copies -------------------------------------------------------------------
const locations = db.prepare('SELECT id FROM locations ORDER BY id').all();
const copies = buildCopies(rng, books, locations);
const insertCopy = db.prepare(`INSERT INTO copies (book_id, location_id, barcode, status, created_at) VALUES (?, ?, ?, 'in_library', ?)`);
db.exec('BEGIN');
for (const c of copies) {
  insertCopy.run(c.book_id, c.location_id, c.barcode, NOW.toISOString());
}
db.exec('COMMIT');
console.log(`Seeded ${copies.length} copies.`);

const allCopies = db.prepare('SELECT id FROM copies ORDER BY id').all().map((r) => r.id);

// 5. Demo loans + queued/ready reservations for a.merritt ---------------------
const demo = members.find((m) => m.username === 'a.merritt');
const usedCopyIds = new Set();

function freeCopyFor(userId, preferredUsed) {
  for (;;) {
    const id = allCopies[Math.floor(houseRng() * allCopies.length)];
    if (usedCopyIds.has(id)) continue;
    if (preferredUsed && preferredUsed.has(id)) continue;
    return id;
  }
}

function insertLoan(userId, copyId, checkedOutDaysAgo, dueAt) {
  const out = new Date(NOW.getTime() - checkedOutDaysAgo * 86400000);
  db.prepare(`INSERT INTO loans (copy_id, user_id, checked_out_at, due_at, renewed_count, created_at) VALUES (?, ?, ?, ?, 0, ?)`).run(
    copyId, userId, out.toISOString(), dueAt.toISOString(), out.toISOString()
  );
  db.prepare(`UPDATE copies SET status = 'checked_out' WHERE id = ?`).run(copyId);
}

function insertReservation(userId, copyId, status, createdAgoMs, expiresInMs) {
  const created = new Date(NOW.getTime() - createdAgoMs);
  let readyAt = null, expiresAt = null;
  if (status === 'ready') {
    readyAt = new Date(NOW.getTime() - (createdAgoMs > 3600000 ? createdAgoMs : 3600000));
    expiresAt = new Date(NOW.getTime() + expiresInMs);
  }
  db.prepare(`INSERT INTO reservations (copy_id, user_id, status, created_at, ready_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    copyId, userId, status, created.toISOString(),
    readyAt ? readyAt.toISOString() : null,
    expiresAt ? expiresAt.toISOString() : null
  );
}

// a.merritt: two volumes out on the shelf
const demoLoanCopies = [];
for (let i = 0; i < 2; i++) {
  const copyId = freeCopyFor(demo.id);
  usedCopyIds.add(copyId);
  demoLoanCopies.push(copyId);
}
// Keep the two demo loans distinct from each other by copy.
insertLoan(demo.id, demoLoanCopies[0], intInRange(houseRng, 3, 10), new Date(NOW.getTime() + 11 * 86400000));
insertLoan(demo.id, demoLoanCopies[1], intInRange(houseRng, 2, 5), new Date(NOW.getTime() + 12 * 86400000));

// a.merritt: one queued reservation
const demoQueuedCopy = freeCopyFor(demo.id);
usedCopyIds.add(demoQueuedCopy);
insertReservation(demo.id, demoQueuedCopy, 'queued', 86400000, 0);

// a.merritt: one ready reservation (claimable)
const demoReadyCopy = freeCopyFor(demo.id);
usedCopyIds.add(demoReadyCopy);
insertReservation(demo.id, demoReadyCopy, 'ready', 2 * 3600000, 46 * 3600000);

// ~6 ready reservations elsewhere, owned by other members
const otherMembers = members.filter((m) => m.id !== demo.id);
let seededReady = 0;
let attempts = 0;
while (seededReady < 6 && attempts < 400) {
  attempts++;
  const member = pick(houseRng, otherMembers);
  const copyId = freeCopyFor(member.id);
  if (usedCopyIds.has(copyId)) continue;
  usedCopyIds.add(copyId);
  insertReservation(member.id, copyId, 'ready', 2 * 3600000, intInRange(houseRng, 4, 48) * 3600000);
  seededReady++;
}
console.log(`Seeded ${seededReady} ready reservations elsewhere.`);

// 6. Reviews ------------------------------------------------------------------
const reviewTarget = Math.floor(insertedBooks * 0.35);
const reviewUsers = members.map((m) => m.id);
const insertReview = db.prepare(`INSERT OR IGNORE INTO reviews (book_id, user_id, rating, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`);
let reviewCount = 0;
db.exec('BEGIN');
for (const book of books) {
  if (houseRng() >= 0.42) continue; // ~40% of books carry a review
  const n = intInRange(houseRng, 1, 3);
  const used = new Set();
  for (let i = 0; i < n; i++) {
    const userId = pick(houseRng, reviewUsers);
    if (used.has(userId)) continue;
    used.add(userId);
    const rating = intInRange(houseRng, 2, 5);
    const comment = houseRng() < 0.9 ? pick(houseRng, REVIEW_COMMENTS) : '';
    const daysAgo = intInRange(houseRng, 1, 240);
    const when = new Date(NOW.getTime() - daysAgo * 86400000);
    const r = insertReview.run(book.id, userId, rating, comment, when.toISOString(), when.toISOString());
    if (r.changes > 0) reviewCount++;
  }
}
db.exec('COMMIT');
console.log(`Seeded ${reviewCount} reviews.`);

console.log('');
console.log('Seed summary');
console.log(`  books      ${db.prepare('SELECT COUNT(*) AS n FROM books').get().n}`);
console.log(`  copies     ${db.prepare('SELECT COUNT(*) AS n FROM copies').get().n}`);
console.log(`  locations  ${db.prepare('SELECT COUNT(*) AS n FROM locations').get().n}`);
console.log(`  members    ${db.prepare('SELECT COUNT(*) AS n FROM users').get().n}`);
console.log(`  loans      ${db.prepare('SELECT COUNT(*) AS n FROM loans').get().n}`);
console.log(`  reservations ${db.prepare('SELECT COUNT(*) AS n FROM reservations').get().n}`);
console.log(`  reviews    ${db.prepare('SELECT COUNT(*) AS n FROM reviews').get().n}`);
console.log('');
console.log('Demo login: a.merritt / demo1234 (a.merritt@athenaeum.example)');
