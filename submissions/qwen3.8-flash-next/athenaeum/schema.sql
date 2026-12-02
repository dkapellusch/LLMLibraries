-- Athenaeum: private rare-book library schema

CREATE TABLE members (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    email     TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL,
    role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'staff')),
    joined    TEXT NOT NULL DEFAULT (date('now'))
);

CREATE TABLE locations (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    address TEXT NOT NULL,
    hours   TEXT NOT NULL
);

CREATE TABLE books (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    author      TEXT NOT NULL,
    year        INTEGER,
    subject     TEXT NOT NULL,
    rarity      TEXT NOT NULL CHECK (rarity IN ('common', 'scarce', 'rare')),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    shelfmark   TEXT NOT NULL,
    description TEXT NOT NULL
);

CREATE INDEX idx_books_subject ON books(subject);
CREATE INDEX idx_books_title  ON books(title);
CREATE INDEX idx_books_author  ON books(author);

CREATE TABLE loans (
    id          INTEGER PRIMARY KEY,
    book_id     INTEGER NOT NULL REFERENCES books(id),
    copy_id     INTEGER NOT NULL REFERENCES copies(id),
    member_id   INTEGER NOT NULL REFERENCES members(id),
    due         TEXT NOT NULL,
    renewals    INTEGER NOT NULL DEFAULT 0 CHECK (renewals >= 0),
    returned_at TEXT
);

CREATE INDEX idx_loans_member ON loans(member_id);
CREATE INDEX idx_loans_open ON loans(book_id) WHERE returned_at IS NULL;

CREATE TABLE copies (
    id         INTEGER PRIMARY KEY,
    book_id    INTEGER NOT NULL REFERENCES books(id),
    status     TEXT NOT NULL CHECK (status IN ('available', 'checked_out', 'held')),
    held_for   INTEGER REFERENCES members(id),
    loan_id    INTEGER UNIQUE REFERENCES loans(id)
);

CREATE INDEX idx_copies_book ON copies(book_id);

CREATE TABLE holds (
    id           INTEGER PRIMARY KEY,
    book_id      INTEGER NOT NULL REFERENCES books(id),
    member_id    INTEGER NOT NULL REFERENCES members(id),
    placed_at    TEXT NOT NULL,
    released_at  TEXT,
    satisfied_at TEXT
);

CREATE INDEX idx_holds_book ON holds(book_id);
CREATE UNIQUE INDEX uniq_active_hold ON holds(book_id, member_id)
    WHERE released_at IS NULL AND satisfied_at IS NULL;

CREATE TABLE reviews (
    id         INTEGER PRIMARY KEY,
    book_id    INTEGER NOT NULL REFERENCES books(id),
    member_id  INTEGER NOT NULL REFERENCES members(id),
    rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (book_id, member_id)
);

CREATE TABLE notices (
    id         INTEGER PRIMARY KEY,
    member_id  INTEGER NOT NULL REFERENCES members(id),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    read_at    TEXT
);
