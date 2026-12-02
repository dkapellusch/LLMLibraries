# The Athenaeum

A small, private catalogue of rare books — five locations, thousands of volumes, members who can borrow, queue, renew, and review.

Built as a complete, zero-dependency full-stack application: **Node.js** (`node:http`, `node:sqlite`) rendering server-side HTML with a warm paper-and-brass visual language. No build step, no npm install, no client-side JavaScript.

## Quick start

Requires **Node.js ≥ 22.5** (tested on Node 26). No dependencies to install.

```console
$ npm run seed     # populates data/catalog.db (skips if already seeded)
$ npm start        # http://127.0.0.1:3000
```

Then open <http://127.0.0.1:3000>. The seeded demo data gives you a working collection with a login:

| | |
|---|---|
| URL | <http://127.0.0.1:3000> |
| Demo member | `a.merritt` / `demo1234` (email `a.merritt@athenaeum.example`) |

The seeded member has two volumes on loan, one queued reservation, and one ready reservation (use the *Claim* button on their account page to try the queue flow end to end).

### Resetting the demo data

```console
$ npm run seed:force   # wipes and re-seeds the database
```

### Running the tests

```console
$ npm test
```

The suite spins up an ephemeral app on a temporary SQLite file and ephemeral port (11 tests: auth flows, search, checkout, the full reserve→return→claim queue cycle, reviews, CSRF rejection). It never touches the demo database.

## Features

**Catalog**
- Search across titles, authors, publishers, subjects, ISBNs, and editions (with per-field relevance ranking)
- Browse by subject (8 subjects, with counts), by location, and in a paginated collection grid (24/page)
- Sort: relevance, title, year, rating, newest
- Book detail pages: edition, pages, publisher, condition note, description, per-copy availability, copies per location

**Circulation**
- Check out a physical copy (a printed loan, due in 14 days)
- Reserve a copy that is on loan; join a per-copy queue
- Reservation queueing with a 48-hour claim window: when a loan returns, the earliest queued reservation becomes *ready*; ready copies cannot be checked out by others
- Renew once (only when nobody is queued on the copy)
- Return volumes from the account page
- 6 open loans per member; one reservation per copy per member

**Community**
- Member registration and session-based login (scrypt password hashes, httpOnly session cookies, double-submit CSRF)
- Reviews: one rating (1–5 stars) plus an optional comment per member per volume, with average rating and review counts surfaced everywhere
- Member accounts: current loans, upcoming returns, reservations, and your reviews

**Seeded dataset**
- 5 locations, 12 members, 5,200 books, 8,627 copies, ~4,000 reviews, plus a small set of demo loans and ready/queued reservations

## Architecture

```
src/
├── index.js        Entry point — env config (ATHENAEUM_DB, PORT, HOST), graceful shutdown
├── app.js          Router, per-request pipeline, all route handlers, queue sweep
├── db.js           SQLite open + schema (WAL, foreign keys) + indexes
├── auth.js         scrypt hashing, session/cookie helpers, CSRF helpers
├── seed.js         Deterministic seed (--force to re-seed)
├── lib/
│   ├── data.js      Deterministic catalog generator (mulberry32 PRNG)
│   ├── html.js      Escaping, stars, rating badges, date formatting
│   └── render.js    Layout shell + shared HTML helpers
└── pages/
    ├── home.js      Stat row, subject grid, featured, recent, locations
    ├── search.js    Search form, filters, subject chips, pager
    ├── detail.js    Book detail, copies, queue actions, reviews, related
    ├── account.js   Loans / reservations / reviews
    ├── auth.js      Register / login / not-found pages
    ├── misc.js      Subjects and locations pages
    └── _common.js   Shared components (search form, book card, chips, empty states)

src/public/          styles.css (warm-paper stylesheet) + favicon.svg
test/app.test.js     End-to-end tests (ephemeral app + temp SQLite)
```

**Stack**: `node:http` (hand-rolled router with `:param` path templates), `node:sqlite` (synchronous, WAL), server-rendered HTML with inline CSS. No client JS — every state-changing control is a plain form with a CSRF hidden input.

**Request pipeline**: parse URL → sweep expired reservations → resolve session → build ctx → POST body parse + CSRF check → route → render → 302/200 response with `Set-Cookie` discipline (fresh CSRF token per visit, one-shot flash cookie, clear-on-logout).

### Data model

`locations` · `users` · `sessions` · `books` · `copies` (one per physical volume, with barcode) · `loans` (14-day period, `renewed_count` capped at 1) · `reservations` (per-copy queue with 48h ready windows) · `reviews` (one per user per book)

## Design notes

- **Warm paper + green + brass**, serif display type, 1px hairline rules, no gradients; tabular numerals for counts and ratings.
- **A quiet page, not a dashboard**: the home page leads with the collection and the subjects, not with widgets.
- **Deterministic everything**: catalog, copies, loans, and reviews are generated from fixed PRNG seeds — the same seed data every time, and tests never depend on it.
- **Correctness over cleverness**: SQLite `?` placeholders everywhere, `timingSafeEqual` for CSRF comparison, scrypt for passwords, foreign keys on, unique constraints on username/email/isbn/barcode.

## Limitations

- Single-process, single-laptop SQLite — no concurrent write scaling, no multi-server deployment.
- No staff role: members borrow, return, and renew for themselves; there is no admin interface.
- 30-day sessions and 48-hour reservation windows are fixed constants.
- Reviews are not paginated (fine at book scale; a future addition for long-read volumes).
- Sessions and flash tokens are cookies; no email-based password reset.

## Configuration

| Environment variable | Default | Purpose |
|---|---|---|
| `ATHENAEUM_DB` | `data/catalog.db` | SQLite database path |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind host |

## License

Private — no license.
