# The Reading List

A private library for a collection of rare books — multiple locations,
member accounts, catalog search, reservations with queueing and renewals,
and reader reviews.

## Stack

- **Node.js** (≥22) with zero runtime dependencies
- **SQLite** via the built-in `node:sqlite` driver
- Vanilla HTML/CSS/JS — no build step

## Setup

```bash
node server.js
```

That is the whole install. On first run the database is created and seeded
with 5,200 books, 4 locations, and a demo librarian account.

Open http://localhost:8787

- Librarian login: `librarian@library.example` / `librarian`
- Seeded member accounts use the password `member` (e.g. `member1@members.example`)

Environment variables:

- `PORT` — port to listen on (default `8787`)
- `LIBRARY_DB` — path to the SQLite database (default `./library.db`)

To reseed, delete `library.db*` and restart.

## Tests

```bash
node --test tests/api.test.js
```

Runs the server on a scratch database and exercises registration, login,
search, reservation, queue promotion, renewals, returns, and reviews.

## Layout

- `server.js` — HTTP router + JSON API
- `lib/db.js` — schema, connection, password hashing
- `lib/seed.js` — deterministic seed generator
- `lib/covers.js` — generative SVG covers
- `public/` — SPA shell, stylesheet, client logic
- `tests/api.test.js` — end-to-end API tests
