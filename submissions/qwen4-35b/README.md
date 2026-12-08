# The Shelf

A private lending library for rare books: 5,200 titles held across six
reading rooms, with member logins, catalogue search, reservations,
queues, returns and renewals.

Python 3 and Flask on top of SQLite. No ORM, no frontend build, no
framework CSS — one stylesheet, Jinja templates, and the standard
library.

## Setup

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m library.seed --reset     # builds library.db (a few seconds)
.venv/bin/python -m library                  # http://127.0.0.1:5001
```

Sign in with any seeded member, for example
`peregrine.quill@example.com` with the password `open-stack`.

The seed is deterministic: the same book count always produces the same
collection. `--books N` changes the size; `--db PATH` moves the database.

## Tests

```sh
.venv/bin/python -m pytest
```

Thirty-three tests drive every rule through the HTTP layer — borrowing,
holds, queue promotion, cancellations, renewals, reviews, and the
authorisation edges — plus seed determinism and the collection minimum.

## How the library behaves

- A loan runs three weeks; two renewals of fourteen days each, refused
  while anyone else waits for the title. Five titles at a time.
- Reserving a title with a free copy holds it for pickup; otherwise you
  join the queue. Returns and cancellations promote the next member.
- One active loan per member per title, and one reservation per member
  per title.
- Reviews are one per member per title, rated one to five.

## Layout

```
library/__init__.py   app factory, CSRF guard, session wiring
library/db.py         connection, schema init
library/domain.py     the library rules, independent of Flask
library/views.py      routes and templates glue
library/seed.py       deterministic collection generator
library/schema.sql    tables and constraints
templates/            Jinja pages
static/style.css      the whole visual language
tests/                end-to-end and seed tests
```

## Notes

- Passwords are hashed with Werkzeug's salted hashes; sessions are
  signed cookies; every POST carries a CSRF token.
- `LIBRARY_SECRET` overrides the development secret key; `LIBRARY_DB`
  overrides the database path.
- Dates are stored as ISO text and compared lexicographically, which
  SQLite orders correctly.