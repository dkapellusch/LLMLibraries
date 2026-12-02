import { openDb, hashPassword } from './db.js';

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

const LOCATIONS = [
  { name: 'The Reading Room', city: 'Old Quarter', notes: 'Flagship hall of the collection.' },
  { name: 'The Annex', city: 'Harbor District', notes: 'Reference and maritime works.' },
  { name: 'The Rare Press', city: 'Mill Lane', notes: 'First editions and signed volumes.' },
  { name: 'The Cloister', city: 'University Hill', notes: 'Medieval codices and early prints.' },
];

const GENRES = [
  'Poetry', 'History', 'Science', 'Philosophy', 'Travel', 'Biography',
  'Fiction', 'Cartography', 'Natural History', 'Mathematics', 'Theology', 'Architecture',
];

const FIRST = ['Elias', 'Maren', 'Tomas', 'Isolde', 'Anselm', 'Ruth', 'Caspar', 'Lena', 'Otto', 'Ines', 'Henrik', 'Agata', 'Theo', 'Mira', 'Lucien', 'Freya', 'Aldous', 'Clara', 'Emil', 'Sable', 'August', 'Beatrix', 'Nils', 'Helena'];
const LAST = ['Halloway', 'Marchetti', 'Ibsen', 'Ashford', 'Lindqvist', 'Okafor', 'Beaumont', 'Renard', 'Castellan', 'Moreau', 'Stiles', 'Haugen', 'Delacroix', 'Mercer', 'Vane', 'Aldous', 'Quill', 'Ferro', 'Marlowe', 'Reyes', 'Thorne', 'Ashwell', 'Braun', 'Iben'];

const TITLES_A = ['The', 'The Last', 'The Quiet', 'The Hidden', 'The Lost', 'The Unseen', 'The Salt', 'The Cartography of', 'Letters from', 'Notes on', 'The Memory of', 'The Art of', 'The Weight of', 'The Silence of', 'The Garden of', 'The Ledger of', 'An Atlas of', 'A Treatise on', 'The Book of', 'The Measure of'];
const ART = (w) => (/^[aeiou]/i.test(w) ? 'An' : 'A');
const TITLES_B = ['Salt', 'Hours', 'Gardens', 'Shadows', 'Embers', 'Margins', 'Tides', 'Lanterns', 'Archive', 'Meridian', 'Silence', 'Orchard', 'Compass', 'Winter', 'Harvest', 'Relics', 'Revelations', 'Garden', 'Mirrors', 'Fields', 'Archives', 'Voyage', 'Almanac', 'Foundries', 'Clocks', 'Chimes', 'Rivers', 'Palaces', 'Libraries', 'Writings'];
const TITLES_C = ['Lost', 'Untold', 'Forgotten', 'Vanished', 'Unseen', 'Burning', 'Frozen', 'Golden', 'Iron', 'Silent', 'Distant', 'Immortal', 'Wandering', 'Hollow', 'Luminous', 'Patient'];

function makeTitle(r) {
  const style = Math.floor(r() * 7);
  const b = pick(r, TITLES_B); const c = pick(r, TITLES_C);
  if (style === 0) return `The ${b} of ${c} ${pick(r, TITLES_B)}`;
  if (style === 1) return b.endsWith('s') ? `The ${b} ${c}` : `${ART(b)} ${b} ${c}`;
  if (style === 2) return `${b} ${c}`;
  if (style === 3) return b.endsWith('s') ? `The ${b}` : `${ART(b)} ${b}`;
  if (style === 4) return `On the ${b} ${c}`;
  if (style === 5) return `${pick(r, TITLES_A)} ${b}`;
  return `The ${c} ${pick(r, TITLES_B)} of ${pick(r, TITLES_B)}`;
}

const DESC_BANK = [
  (t, g) => `A ${g.toLowerCase()} study that moves slowly, rewarding the reader who lingers. ${t} traces ideas that most accounts leave at the margins.`,
  (t, g) => `Published in an era when ${g.toLowerCase()} was not yet a discipline but a lived practice. The prose is spare and the argument unhurried.`,
  (t, g) => `Assembled from notebooks, maps, and overheard conversations. A remarkable portrait of ${g.toLowerCase()} seen from the margins of the known.`,
  (t, g) => `A dense, beautifully written ${g.toLowerCase()} work. Each chapter re-frames the one before it; some readers reread the opening again.`,
  (t, g) => `Part record, part meditation. ${t} is shelved near other works that reward obsessive attention.`,
  (t, g) => `Edited late in life, with corrections in the author's own hand. The result reads as a quiet manifesto on the ${g.toLowerCase()} that the age could not yet name.`,
  (t, g) => `A small, exact volume. ${t} proceeds by accumulation — one anecdote, one diagram, one observation — until the whole picture emerges.`,
  (t, g) => `Read in context of the author's other work, this is less a treatise than a portrait. ${g[0].toUpperCase()}${g.slice(1)}, here, is treated as a way of paying attention.`,
];

const REVIEW_BANK = [
  'Quietly absorbing. I reread the opening chapter twice.',
  'Restored a feeling of care for a subject I thought I understood.',
  'Dense but worth it. The footnotes alone earn the stacking shelf.',
  'Beautifully written. Slow to build, generous at the end.',
  'A rare book that reads like a living conversation.',
  'Not always linear, but patient readers are rewarded.',
  'I keep circling back to it. The best in its genre I have read this year.',
  'An unhurried argument for paying close attention to the ordinary.',
];

export function seed() {
  const db = openDb();
  const existing = db.prepare('SELECT COUNT(*) c FROM books').get().c;
  if (existing > 0) { db.close(); return { books: existing, seeded: false }; }

  const r = mulberry32(20261201);
  db.exec('BEGIN');
  const insertLoc = db.prepare('INSERT INTO locations(name,city,notes) VALUES(?,?,?)');
  const locIds = LOCATIONS.map((l) => { insertLoc.run(l.name, l.city, l.notes); return db.prepare('SELECT id FROM locations WHERE name=?').get(l.name).id; });

  const insertMember = db.prepare('INSERT INTO members(email,name,password_hash) VALUES(?,?,?)');
  const adminId = (insertMember.run('librarian@library.example', 'The Librarian', hashPassword('librarian'))).lastInsertRowid;
  const memberIds = [];
  for (let i = 0; i < 60; i++) {
    const name = `${pick(r, FIRST)} ${pick(r, LAST)}`;
    const email = `member${i + 1}@members.example`;
    memberIds.push((insertMember.run(email, name, hashPassword('member'))).lastInsertRowid);
  }

  const insertBook = db.prepare('INSERT INTO books(title,author,genre,location_id,copies,pages,year,isbn,description) VALUES(?,?,?,?,?,?,?,?,?)');
  const insertReview = db.prepare('INSERT INTO reviews(book_id,member_id,rating,body) VALUES(?,?,?,?)');

  const seen = new Set();
  let reviewCount = 0;
  for (let i = 0; i < 5200; i++) {
    let title;
    do { title = makeTitle(r); } while (seen.has(title));
    seen.add(title);
    const author = `${pick(r, FIRST)} ${pick(r, LAST)}`;
    const genre = pick(r, GENRES);
    const locationId = pick(r, locIds);
    const copies = r() < 0.6 ? 1 : r() < 0.75 ? 2 : 3;
    const pages = 120 + Math.floor(r() * 640);
    const year = 1840 + Math.floor(r() * 185);
    const isbn = `978-0-${String(Math.floor(r() * 90000000) + 10000000)}-${Math.floor(r() * 900) + 100}-${Math.floor(r() * 9)}`;
    const description = pick(r, DESC_BANK)(title, genre);
    const res = insertBook.run(title, author, genre, locationId, copies, pages, year, isbn, description);
    const bookId = res.lastInsertRowid;

    const reviewNum = Math.floor(r() * 5);
    for (let j = 0; j < reviewNum; j++) {
      const mid = pick(r, memberIds);
      try {
        insertReview.run(bookId, mid, 3 + Math.floor(r() * 3), pick(r, REVIEW_BANK));
        reviewCount++;
      } catch { /* duplicate review for book */ }
    }
  }

  db.exec('COMMIT');
  db.close();
  return { books: 5200, members: 61, reviews: reviewCount, seeded: true };
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const out = seed();
  console.log('Seeded:', out);
}
