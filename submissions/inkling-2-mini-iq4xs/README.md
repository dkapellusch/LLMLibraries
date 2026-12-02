# The Athenaeum

A private library for rare books. Catalog, reservations, queueing, returns, renewals and reviews — backed by SQLite, with no third-party dependencies.

## Stack

- **Runtime:** Node.js (22.5+, developed against Node 26)
- **Database:** SQLite via the built-in `node:sqlite` module
- **Rendering:** server-side HTML, hand-built templates, zero build step, zero npm packages

## Quick start

```sh
npm run seed      # creates data/library.db with 5,000 titles, 4 reading rooms, demo members
npm start         # serves at http://127.0.0.1:3210
```

Then open http://127.0.0.1:3210 — or the alternate port with `PORT=8080 npm start`.

## Seeding and re-seeding

```sh
npm run seed          # refuses to overwrite an existing database
npm run seed:force    # deletes all data and re-seeds from scratch
```

The seed is deterministic: same content every time. It covers:

- 5,000 titles (~31 curated public-domain works plus generated volumes across 14 subjects)
- 1–4 copies per title, distributed across the 4 reading rooms
- 600 reviews authored by the demo members

### Demo members

| username   | password            |
|------------|---------------------|
| `reader`   | `library-reader`    |
| `copyist`  | `library-copyist`   |
| `archivist`| `library-archivist` |

## Features

- **Catalog & search** — full-collection search over title, author, subject and description, with relevance ranking, subject/location filters and multiple sort orders.
- **Multiple locations** — the Reading Room, the Archive Wing, the Map Vault and the Closed Stacks. Every copy lives in one room; the catalog and each room page show where a title is housed and how many copies are available.
- **Reservations & queueing** — reserve a copy immediately, or join the queue when every copy is out. When a copy is returned, the next member in the queue is assigned it automatically (21-day loan).
- **Returns & renewals** — return a copy early or cancel a queued request; renew a loan up to twice (when no other requester is waiting and the due date has not passed).
- **Reviews** — rate a title 1–5 and write a short review; one review per member per title, editable in place.
- **Account page** — on-loan copies, queued requests with queue position, and recent returns.

## Tests

```sh
npm test
```

18 integration tests cover registration and sign-in validation, catalog filters, book detail rendering, the full loan lifecycle (reserve → queue → return → automatic promotion, renewal and early-cancel), review upsert, and the seed itself.

## Project layout

```
src/
  server.js      entry point (http.createServer)
  app.js         router and request handling
  db.js          SQLite schema + connection
  auth.js        scrypt hashing, sessions, validation
  seed.js        deterministic seeding (5,000 titles)
  seed_data.js   curated catalog + generated content pools
  catalog.js     search, browsing, stats
  loans.js       reservation / queue / return / renew logic
  templates.js   HTML pages (server-rendered)
  helpers.js     escaping, dates, formatting
public/app.css   the entire stylesheet
test/            node:test integration tests
data/            SQLite database (gitignored)
```

## Design notes

The visual language is intentionally quiet: ink on warm paper, serif headlines (Noto Serif) against small-caps sans labels, hairline rules, no gradients, no cards with shadows. Each title is given a colored spine derived from its subject, which is the only place the palette spreads.

## Security & privacy

Passwords are never stored in plaintext (scrypt, per-member salt). Sessions are random tokens stored hashed in the database, carried in HttpOnly cookies. Registration is public by design (a private library with open membership); the site is not internet-facing by default. Do not expose the port publicly without an HTTPS reverse proxy.
