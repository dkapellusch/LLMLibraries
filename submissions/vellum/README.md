# Vellum

A private library of rare books, in five branches, for twelve members — and a
catalog of 5,358 titles drawn from the Internet Archive.

The API is designed in [Muffin Top](https://staging.muffin-top.com/docs/quick-start/):
one GraphQL schema, `contract/library.graphql`, rendered by the Muffin Top
engine.

That engine runs *inside the server*, at boot. `src/contract.js` renders the
schema in process and builds the routing table from it: which requests exist,
what their input may be, and which error codes each operation declares.
`src/api.js` contains no routes, no parameter parsing, and no validation — only
22 handlers, one per operation, named by the contract's own `operationId`. A
handler that the schema does not describe, or an operation with no handler,
fails at startup.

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
npm test             # 41 end-to-end tests over HTTP
npm run contract:check   # Muffin Top reports no errors for the schema
```

The tests start the server on a temporary database, so they never touch the
demo data. They cover search and paging, membership, borrowing, renewals, the
queue, hold expiry, and reviews; a conformance pass then walks every operation
in `contract/openapi.json`, and a shape pass checks each real response against
the `required` fields and declared types of the schema it names.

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
Member, Book, Reservation, Review — with custom methods for search, for joining
and signing in, and for the reservation lifecycle (`collect`, `renew`, `return`,
`cancel`, `mine`).

The server renders that schema through `@muffin-top/engine` **at boot**, in
process, and routes from the result. `src/contract.js` holds one table built
from the engine's own design: every operation, the path Muffin Top gives it, the
parameters and request body it declares, and the error codes the schema lists.
Nothing about an endpoint is written twice, and there is no checked-in document
for the server to fall out of step with.

```sh
npm run contract        # write contract/openapi.json for clients and tests
npm run contract:check  # report problems without writing
```

`contract/openapi.json` is still generated and checked in, because it is the
artifact a client generator consumes; the tests walk real responses against it.
The server itself never reads it — deleting the file breaks only the tests.

What the notation is doing, beyond describing routes:

| Feature | Where it comes from | What the server does |
| --- | --- | --- |
| Paths, verbs, parameters | `@resource`, `@query`, `@mutation` | one handler per `operationId` |
| Validation | `@pattern`, `@length`, `@range`, `@format`, enums | checked before a handler runs |
| Cursor paging | the style's `limit`/`cursor` | keyset cursor, `self`/`first`/`next` links |
| Filtering and sorting | `@filterBy`, `@sortBy` | one query parameter and `sort` field per mark |
| Error codes | standard methods, `@errors` | a handler's undeclared code is refused |
| References | `@subset` | the id-and-name object the schema names |
| `?embed=` | `@expandable` | the whole referenced resource |
| `GET /books/batch` | `@resource(get: MANY)` | a batch fetch by id |

`npm run contract:check` reports no errors. It warns `rest/verb-free-urls` for
each custom method, which is expected: Zalando's guideline prefers state changes
through `PATCH` on a status field. A reservation's lifecycle is a domain action
with preconditions, not a field write, so the verb is deliberate. It also warns
that a batch get and `mine` return whole lists, which is the tradeoff those two
operations make: `mine` is one member's own claims, and a batch is explicitly
bounded by the ids asked for.

Shapes come from the document too: `snake_case` fields, `application/merge-patch+json`
for updates, `application/problem+json` errors with the canonical code in
`type`, and optional fields absent rather than null. The client asks for the
contract's own sort vocabulary (`sort=-create_time`, `sort=author`). A leading
`-` reverses that field's default order rather than forcing descending, so
`-rating` means worst first on a list that already reads newest first.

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
contract/openapi.json      the generated contract, for clients and tests
src/contract.js            renders the schema and routes from it
src/api.js                 22 handlers, one per operationId
src/library.js             the rules: borrowing, queues, renewals, reviews
src/db.js                  schema, password hashing, transactions
src/ids.js                 typed identifiers
public/                    the client: no framework, no build
scripts/fetch-catalog.mjs  rebuilds the catalog snapshot
scripts/seed.mjs           creates and fills the database
test/library.test.js       end-to-end tests
```

## How the contract is used

```
library.graphql ──@muffin-top/engine (in process, at boot)──▶ src/contract.js
                                                                  │
                                            match()  ─────────────┤ which requests exist
                                            validate()  ──────────┤ patterns, lengths, ranges
                                            errors per method ────┤ which codes it may fail with
                                                                  ▼
                                                            src/api.js handlers

        └────────────── npm run contract ──▶ contract/openapi.json  (clients, tests)
```

Three things follow from that, and they are the reason the contract is worth
generating rather than describing:

- A malformed id is `400 INVALID_ARGUMENT`, because the schema gives ids a
  `@pattern`. An unknown id is `404 NOT_FOUND`. The code that decides is the
  schema's, not a handler's.
- An out-of-range rating, a short review, a bad email, or an unknown genre is
  rejected before any handler runs, from the same `@range`, `@length`,
  `@format`, and enum declarations the contract publishes.
- `/books/search` wins over `/books/{book-id}` because a literal path segment
  is more specific than a parameter — resolved from the document, not from the
  order of `route(...)` calls in a file.

The same rule runs in the other direction: a response is only correct if it
matches the document. The shape tests request each operation, sign in where
needed, and walk the reply against the named schema, failing on a missing
required field, an undeclared field, or a value of the wrong type.
