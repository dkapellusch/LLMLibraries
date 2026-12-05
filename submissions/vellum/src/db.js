// Storage: one SQLite file, opened through Node's built-in driver. Every
// mutation the API performs runs inside a transaction.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scryptSync, timingSafeEqual, randomBytes } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB = join(HERE, '..', 'data', 'library.db');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS locations (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  address     TEXT NOT NULL,
  hours       TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS books (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  author       TEXT NOT NULL,
  year         INTEGER NOT NULL,
  publisher    TEXT,
  language     TEXT,
  description  TEXT NOT NULL,
  genre        TEXT NOT NULL,
  location_id  TEXT NOT NULL REFERENCES locations(id),
  shelf_mark   TEXT NOT NULL,
  copies       INTEGER NOT NULL CHECK (copies >= 1),
  source_url   TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS books_title    ON books(title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS books_author   ON books(author COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS books_genre    ON books(genre);
CREATE INDEX IF NOT EXISTS books_location ON books(location_id);
CREATE INDEX IF NOT EXISTS books_created  ON books(created_at);

CREATE TABLE IF NOT EXISTS members (
  id            TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  joined_at     TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  member_id  TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);

CREATE TABLE IF NOT EXISTS reservations (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id),
  member_id  TEXT NOT NULL REFERENCES members(id),
  status     TEXT NOT NULL CHECK (status IN ('QUEUED','READY','ON_LOAN','RETURNED','RELEASED')),
  expires_at TEXT,
  due_at     TEXT,
  renewals   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reservations_book   ON reservations(book_id, status);
CREATE INDEX IF NOT EXISTS reservations_member ON reservations(member_id, status);
-- One live claim per member per title.
CREATE UNIQUE INDEX IF NOT EXISTS reservations_one_live
  ON reservations(book_id, member_id)
  WHERE status IN ('QUEUED','READY','ON_LOAN');

CREATE TABLE IF NOT EXISTS reviews (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id),
  member_id  TEXT NOT NULL REFERENCES members(id),
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (book_id, member_id)
);
CREATE INDEX IF NOT EXISTS reviews_book ON reviews(book_id);
`;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const cost = 16384;
  const derived = scryptSync(password, salt, 32, { N: cost, r: 8, p: 1 });
  return `scrypt$${cost}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, cost, saltHex, hashHex] = (stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const derived = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, {
    N: Number(cost), r: 8, p: 1,
  });
  return timingSafeEqual(expected, derived);
}

export function openDatabase(path = DEFAULT_DB) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

// Runs fn inside a transaction, rolling back if it throws.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
