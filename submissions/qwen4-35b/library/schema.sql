-- The Shelf: schema for the private lending library.

CREATE TABLE IF NOT EXISTS locations (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    address TEXT NOT NULL,
    opened  INTEGER NOT NULL,          -- year the branch opened
    hours   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
    id            INTEGER PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    card_no       TEXT NOT NULL,
    joined        TEXT NOT NULL        -- ISO date
);

CREATE TABLE IF NOT EXISTS books (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    author      TEXT NOT NULL,
    year        INTEGER NOT NULL,
    subject     TEXT NOT NULL,
    imprint     TEXT NOT NULL,         -- publisher line
    rarity      TEXT NOT NULL,         -- Common | Scarce | Rare | Unique
    pages       INTEGER NOT NULL,
    acquired    TEXT NOT NULL,         -- ISO date accessioned
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS copies (
    id          INTEGER PRIMARY KEY,
    book_id     INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    location_id INTEGER NOT NULL REFERENCES locations(id),
    shelf       TEXT NOT NULL          -- shelfmark, shared by all copies of a title
);

-- returned_on IS NULL means the copy is out on loan.
CREATE TABLE IF NOT EXISTS loans (
    id          INTEGER PRIMARY KEY,
    copy_id     INTEGER NOT NULL REFERENCES copies(id),
    member_id   INTEGER NOT NULL REFERENCES members(id),
    borrowed_on TEXT NOT NULL,
    due_on      TEXT NOT NULL,
    renewals    INTEGER NOT NULL DEFAULT 0,
    returned_on TEXT
);

-- state: 'queued' (waiting) or 'ready' (copy held for pickup).
CREATE TABLE IF NOT EXISTS reservations (
    id         INTEGER PRIMARY KEY,
    book_id    INTEGER NOT NULL REFERENCES books(id),
    member_id  INTEGER NOT NULL REFERENCES members(id),
    copy_id    INTEGER REFERENCES copies(id),
    state      TEXT NOT NULL CHECK (state IN ('queued', 'ready')),
    created_on TEXT NOT NULL,
    UNIQUE (book_id, member_id)
);

CREATE TABLE IF NOT EXISTS reviews (
    id         INTEGER PRIMARY KEY,
    book_id    INTEGER NOT NULL REFERENCES books(id),
    member_id  INTEGER NOT NULL REFERENCES members(id),
    rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    text       TEXT NOT NULL,
    written_on TEXT NOT NULL,
    UNIQUE (book_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_books_title    ON books(title);
CREATE INDEX IF NOT EXISTS idx_books_author   ON books(author);
CREATE INDEX IF NOT EXISTS idx_books_subject  ON books(subject);
CREATE INDEX IF NOT EXISTS idx_books_acquired ON books(acquired);
CREATE INDEX IF NOT EXISTS idx_copies_book    ON copies(book_id);
CREATE INDEX IF NOT EXISTS idx_copies_loc     ON copies(location_id);
CREATE INDEX IF NOT EXISTS idx_loans_copy     ON loans(copy_id);
CREATE INDEX IF NOT EXISTS idx_loans_member   ON loans(member_id, returned_on);
CREATE INDEX IF NOT EXISTS idx_res_book       ON reservations(book_id, state);
CREATE INDEX IF NOT EXISTS idx_res_member     ON reservations(member_id, state);
CREATE INDEX IF NOT EXISTS idx_reviews_book   ON reviews(book_id);