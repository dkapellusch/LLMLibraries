# Vellum

A private library of rare books, in five branches, for twelve members — and a
catalog of 5,358 titles drawn from the Internet Archive.

The API is designed in [Muffin Top](https://staging.muffin-top.com/docs/quick-start/):
one GraphQL schema, `contract/library.graphql`, generates the REST contract in
`contract/openapi.json`. The server implements that contract; the client speaks
nothing else.

## Run it

Node 22.5 or later (for `node:sqlite`). No build step and no runtime
dependencies.

```sh
npm install          # the Muffin Top CLI, for regenerating the contract
npm run seed         # creates data/library.db from data/catalog.json
npm start            # http://localhost:4173
```

`npm run seed` is idempotent: it reports the existing title count and stops.
`npm run seed:force` rebuilds the database from the snapshot.

| | |
| --- | --- |
| Demo member | `eleanor@vellum.test` · `rare-books` |
| Other members | `marchmont@`, `ines@`, `thomas@`, `priya@`, `jonah@`, `beatrix@`, `hugh@`, `saoirse@`, `aurelio@`, `nell@`, `cormac@` — all `vellum.test`, same password |

Eleanor has two loans and two queued titles, so the account page shows both
states without any setup.

## Check it

```sh
npm test             # 32 end-to-end tests over HTTP
npm run contract:check   # Muffin Top reports no errors for the schema
```

The tests start the server on a temporary database, so they never touch the
demo data. They cover search and paging, membership, borrowing, renewals, the
queue, hold expiry, reviews, and a conformance pass that walks every operation
in `contract/openapi.json`.

## What the library does

**Catalog.** 5,358 titles, each with a real Internet Archive description and a
source record. Search matches every word against title, author, and
description, then orders by relevance, title, year, or accession. Filter by
category, branch, or immediate availability. Browse by title, author, year, or
accession date. Every list pages by cursor.

**Borrowing.** A copy on the shelf is lent at once, for 21 days. If every copy
is out, a member joins the queue and sees their position; when a copy comes
back, the first member in line is given a held copy with four days to collect
it. A loan renews twice, unless another member is waiting. Returning a copy
hands it straight to the next member.

**Accounts.** A member joins or signs in with an email and password. Sessions
are server-side, in an `HttpOnly` cookie. A member's reservations and reviews
are visible only to them; another member's reservation id returns 404, not 403.

**Reviews.** One review per member per title, 1–5 stars and 20–1200 characters,
editable and deletable by its author. A title shows its mean rating.

## The contract

`contract/library.graphql` is the source of truth. Five resources — Location,
Member, Book, Reservation, Review — with custom methods for search and for the
reservation lifecycle (`collect`, `renew`, `return`, `cancel`, `mine`).

```sh
npm run contract        # regenerate contract/openapi.json
npm run contract:check  # report problems without writing
```

`npm run contract:check` reports no errors. It does report warning
`rest/verb-free-urls` for each custom method, which is expected: Zalando's
guideline prefers state changes through `PATCH` on a status field. A
reservation's lifecycle is a domain action with preconditions, not a field
write, so the verb is deliberate and the contract says `POST .../renew`.

The server implements the document, including its shapes: `snake_case` fields,
`application/merge-patch+json` for updates, `application/problem+json` errors
with the canonical code in `type`, cursor paging with `limit`/`cursor` and
`self`/`first`/`next` links, and `?embed`-free references rendered as
`@subset` objects (`{"id": "...", "name": "..."}`).

## The catalog snapshot

`data/catalog.json` holds 5,358 records from the Internet Archive's advanced
search: title, author, year, publisher, language, description, subject category,
and the source identifier. `scripts/fetch-catalog.mjs` rebuilds it:

```sh
npm run fetch -- --target 6000 --refresh
```

It queries one subject and one era at a time (the service degrades on deep
paging), keeps records whose descriptions read as prose about the work, and
drops catalogue cards, serial issues, and digitisation boilerplate. The snapshot
is checked in; the app never calls the network.

## Layout

```
contract/library.graphql   the schema; the source of truth
contract/openapi.json      generated REST contract
src/db.js                  schema, password hashing, transactions
src/library.js             every rule: borrowing, queues, renewals, reviews
src/api.js                 the HTTP surface, implementing the contract
src/ids.js                 typed identifiers
public/                    the client: no framework, no build
scripts/fetch-catalog.mjs  rebuilds the catalog snapshot
scripts/seed.mjs           creates and fills the database
test/library.test.js       end-to-end tests
```
