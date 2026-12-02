const { openDb } = require('./db');
const { hashPassword } = require('./auth');
const { nowIso, dateIsoFrom } = require('./helpers');
const {
  LOCATIONS, CURATED, SUBJECTS, PUBLISHERS, LANGUAGES, REVIEW_AUTHORS_POSE, DEMO_MEMBERS,
} = require('./seed_data');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function weightedPick(rng, pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of pairs) { r -= w; if (r <= 0) return v; }
  return pairs[pairs.length - 1][0];
}

const DESCRIPTION_OPENERS = [
  'A patient work that repays close reading; it sets out its subject with a certainty its authors would have called settled.',
  'A dense, quietly argued volume, assembled over many years and kept deliberately spare.',
  'A rare surviving account of a subject in its own terms, in prose that is spare where the subject is ambitious.',
  'A modest-looking book with serious ambitions; its structure is as worth noting as its contents.',
  'A working note of real ambition, kept in a hand that trusts its own method.',
  'A careful, unhurried treatment of the subject, patient with its argument and generous with its evidence.',
  'A book whose work is less in what it says than in how it slows the reader down.',
  'A modest treatise that earns its place through the quality of its argument.',
];

const DESCRIPTION_MIDDLE = [
  'Its contents are organised with a logic that rewards patience, and the details repay a second reading.',
  'The accounts are uneven, and that unevenness is part of what makes the book worth keeping.',
  'The prose is spare and the evidence is abundant; the reader is invited to judge.',
  'What it offers is less a conclusion than a map of the questions, and a few carefully laid planks across.',
  'The subjects are set out in a careful sequence, and the arguments are always anchored to their evidence.',
  'It is a book of working methods: not always complete, but unmistakably practical.',
];

const SUBTITLES = [
  'A Collection of Notes',
  'Being a Verified Account',
  'As Also a History',
  'Corrected and Edited',
  'From the First Edition',
  'With Explanatory Plates',
  'etc. Vol. the Second',
  'A Concise Account',
  'Being a Tract of the Subject',
  'With a Testimony of Credit',
  'Corrected by the Compiler',
  'Being a Supplemental Memoir',
  'With Appendix and Index',
  'A Newly Illustrated Account',
  'Corrected at the Request of the Publisher',
];

const DESCRIPTION_CLOSING = [
  'A sensible acquisition for any collection of long memory.',
  'A patient work that holds up remarkably well.',
  'A reminder that a subject can be both obscure and important.',
  'A quiet reminder that one book rarely settles a question.',
  'A modest but useful addition to a well-ordered shelf.',
  'A rare example of a work that is both pleasant and stubborn.',
];

function buildBook(rng, index, subject, usedTitles) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const noun = pick(rng, subject.nouns);
    const pattern = pick(rng, subject.templates);
    const title = `${pattern(noun)}: ${pick(rng, SUBTITLES)}`;
    if (usedTitles.has(title)) continue;
    usedTitles.add(title);
    const author = pick(rng, subject.authors);
    // Rare books are mostly old; a few modern reprints.
    const yearBand = rng();
    const year = yearBand < 0.55 ? 1450 + Math.floor(rng() * 150)
      : yearBand < 0.8 ? 1600 + Math.floor(rng() * 180)
      : 1780 + Math.floor(rng() * 120);
    const middle = pick(rng, DESCRIPTION_MIDDLE);
    const book = {
      title,
      author,
      year,
      publisher: pick(rng, PUBLISHERS),
      subject: subject.name,
      language: weightedPick(rng, LANGUAGES),
      description: `${pick(rng, DESCRIPTION_OPENERS)} ${middle} ${pick(rng, DESCRIPTION_CLOSING)}`,
      created_at: dateIsoFrom(new Date(Date.now() - rng() * 400 * 86400000)),
    };
    return book;
  }
  return null;
}

function generateBooks(rng, count) {
  const books = [];
  const usedTitles = new Set();
  // Curated first: real, public-domain knowledge.
  for (const c of CURATED) {
    usedTitles.add(c.title);
    const language = c.language || 'English';
    books.push({ ...c, publisher: c.publisher || 'Unknown', language, created_at: dateIsoFrom(new Date(Date.now() - rng() * 300 * 86400000)) });
  }
  while (books.length < count) {
    const subject = pick(rng, SUBJECTS);
    const book = buildBook(rng, books.length, subject, usedTitles);
    if (book) books.push(book);
    else break;
  }
  return books.slice(0, count);
}

function seedDatabase(db, { count = 5000 } = {}) {
  const count0 = db.prepare('SELECT COUNT(*) n FROM books').get().n;
  if (count0 > 0) throw new Error(`Database already contains ${count0} books; pass force to reseed`);

  const rng = mulberry32(20261130);
  db.exec('BEGIN');
  try {
    const result = seedInner(db, rng, count);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function seedInner(db, rng, count) {

  // Locations
  const locationId = {};
  for (const loc of LOCATIONS) {
    const info = db.prepare('INSERT INTO locations (name, code, description) VALUES (?, ?, ?)').run(loc.name, loc.code, loc.description);
    locationId[loc.code] = info.lastInsertRowid;
  }

  // Books
  const books = generateBooks(rng, count);
  const bookIds = [];
  const insertBook = db.prepare(`INSERT INTO books (title, author, year, publisher, subject, language, description, created_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const b of books) {
    const info = insertBook.run(b.title, b.author, b.year, b.publisher, b.subject, b.language, b.description, b.created_at);
    bookIds.push(Number(info.lastInsertRowid));
  }

  // Copies: 1-4 per book, distributed randomly across locations
  const insertCopy = db.prepare('INSERT INTO copies (book_id, location_id, status) VALUES (?, ?, ?)');
  const codes = Object.keys(locationId);
  for (const bookId of bookIds) {
    const n = 1 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      insertCopy.run(bookId, locationId[pick(rng, codes)], 'available');
    }
  }

  // Demo members and reviews
  const memberIds = [];
  const insertMember = db.prepare('INSERT INTO members (username, email, password_hash) VALUES (?, ?, ?)');
  for (const m of DEMO_MEMBERS) {
    const info = insertMember.run(m.username, m.email, hashPassword(m.password));
    memberIds.push(Number(info.lastInsertRowid));
  }

  const insertReview = db.prepare('INSERT INTO reviews (book_id, member_id, rating, body, created_at) VALUES (?, ?, ?, ?, ?)');
  const reviewCount = Math.floor(bookIds.length * 0.12);
  const reviewBookIds = [...bookIds];
  for (let i = 0; i < reviewCount; i++) {
    const idx = Math.floor(rng() * reviewBookIds.length);
    const bookId = reviewBookIds.splice(idx, 1)[0];
    // Weighted rating: mostly 4-5.
    const rating = rng() < 0.16 ? 1 : rng() < 0.35 ? 5 : rng() < 0.55 ? 4 : rng() < 0.5 ? 3 : 2;
    const body = pick(rng, REVIEW_AUTHORS_POSE);
    insertReview.run(bookId, pick(rng, memberIds), rating, body, dateIsoFrom(new Date(Date.now() - rng() * 60 * 86400000)));
  }

  return { locations: LOCATIONS.length, books: bookIds.length, members: DEMO_MEMBERS.length, reviews: reviewCount };
}


function main() {
  const force = process.argv.includes('--force');
  const db = openDb();
  if (force) {
    console.log('Resetting database…');
    db.exec(`
      DELETE FROM sessions;
      DELETE FROM reviews;
      DELETE FROM loans;
      DELETE FROM copies;
      DELETE FROM books;
      DELETE FROM members;
      DELETE FROM locations;
    `);
  }
  try {
    const result = seedDatabase(db);
    console.log(`Seeded: ${result.books} books across ${result.locations} locations, ${result.reviews} reviews, ${result.members} demo members.`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
  db.close();
}

if (require.main === module) main();

module.exports = { seedDatabase, generateBooks, mulberry32 };
