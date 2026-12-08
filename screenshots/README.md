# Screenshots

Each submission running from a fresh seed, captured on 2026-12-02 with
[capture.mjs](capture.mjs) at 1280×800 (2× pixel density, light colour scheme);
Vellum was captured on 2026-12-05 from its own seed with the same viewport.
Each row shows the home page, a search, a book page, and the demo member’s own
account page after signing in. Submissions are unmodified.

| Submission | App | Stack | Demo sign-in used |
| --- | --- | --- | --- |
| [vellum](#vellum) | Vellum | Node.js, `node:sqlite`, vanilla client, Muffin Top REST contract | `eleanor@vellum.test / rare-books` |
| [qwen-omp](#qwen-omp) | Aldbury | Node.js, built-in SQLite, vanilla HTML/CSS/JS (hash-routed) | `elena@atelier.lib / rare-books` |
| [luna](#luna) | Library Luna | React, Vite, Express, better-sqlite3 | `alex@lunalibrary.test / luna-demo` |
| [sol-library](#sol-library) | Sol Library | Node.js, built-in SQLite, no dependencies | `reader@asterhouse.test / quietbooks` |
| [inkling-2-mini-q4kxl](#inkling-2-mini-q4kxl) | The Athenaeum | Node.js (node:http, node:sqlite), server-rendered, no dependencies | `a.merritt@athenaeum.example / demo1234` |
| [inkling-2-mini-iq4xs](#inkling-2-mini-iq4xs) | The Athenaeum | Node.js, server-rendered, no dependencies | `reader / library-reader` |
| [inkling-2-mini-mac-mlx](#inkling-2-mini-mac-mlx) | The Reading List | Node.js, built-in SQLite, hash-routed single page, no dependencies | `member1@members.example / member` |
| [qwen3.8-flash-next](#qwen38-flash-next) | Ashdown Library | Python, Flask, SQLite, server-rendered | `eleanor@ashdown.example / bookshelf` |
| [qwen4-35b](#qwen4-35b) | The Shelf | Python, Flask, stdlib `sqlite3`, server-rendered | `peregrine.quill@example.com / open-stack` |

## vellum

**Vellum** — [source](../submissions/vellum/). Run for these captures from the
submission directory: `npm run seed && npm start` (serves on 4173).

The search shown is for “nature”. The book and account pages are reached by
signing in as the demo member.

| Home | Search |
| --- | --- |
| <img src="vellum/1-home.png" width="420" alt="Vellum: home"> | <img src="vellum/2-search.png" width="420" alt="Vellum: search results"> |
| **Book** | **Account** |
| <img src="vellum/3-book.png" width="420" alt="Vellum: book page"> | <img src="vellum/4-account.png" width="420" alt="Vellum: member account"> |

## qwen-omp

**Aldbury** — [source](../submissions/qwen-omp/). Run for these captures from the submission directory: `PORT=14000 node server.js`.

| Home | Search |
| --- | --- |
| <img src="qwen-omp/1-home.png" width="420" alt="Aldbury: home"> | <img src="qwen-omp/2-search.png" width="420" alt="Aldbury: search results"> |
| **Book** | **Account** |
| <img src="qwen-omp/3-book.png" width="420" alt="Aldbury: book page"> | <img src="qwen-omp/4-account.png" width="420" alt="Aldbury: member account"> |

## luna

**Library Luna** — [source](../submissions/luna/). Run for these captures from the submission directory: `npm ci && npm run seed && npm run build && PORT=13000 npm start`.

Luna opens on its sign-in screen; the catalog, book and account pages are shown after signing in.

| Home | Search |
| --- | --- |
| <img src="luna/1-home.png" width="420" alt="Library Luna: home"> | <img src="luna/2-search.png" width="420" alt="Library Luna: search results"> |
| **Book** | **Account** |
| <img src="luna/3-book.png" width="420" alt="Library Luna: book page"> | <img src="luna/4-account.png" width="420" alt="Library Luna: member account"> |

## sol-library

**Sol Library** — [source](../submissions/sol-library/). Run for these captures from the submission directory: `npm run seed && PORT=4173 npm start`.

Searched for “almanac”: Sol’s catalogue has no “garden” titles. Its book page is a dialog over the catalogue.

| Home | Search |
| --- | --- |
| <img src="sol-library/1-home.png" width="420" alt="Sol Library: home"> | <img src="sol-library/2-search.png" width="420" alt="Sol Library: search results"> |
| **Book** | **Account** |
| <img src="sol-library/3-book.png" width="420" alt="Sol Library: book page"> | <img src="sol-library/4-account.png" width="420" alt="Sol Library: member account"> |

## inkling-2-mini-q4kxl

**The Athenaeum** — [source](../submissions/inkling-2-mini-q4kxl/). Run for these captures from the submission directory: `npm run seed && PORT=13001 npm start`.

| Home | Search |
| --- | --- |
| <img src="inkling-2-mini-q4kxl/1-home.png" width="420" alt="The Athenaeum: home"> | <img src="inkling-2-mini-q4kxl/2-search.png" width="420" alt="The Athenaeum: search results"> |
| **Book** | **Account** |
| <img src="inkling-2-mini-q4kxl/3-book.png" width="420" alt="The Athenaeum: book page"> | <img src="inkling-2-mini-q4kxl/4-account.png" width="420" alt="The Athenaeum: member account"> |

## inkling-2-mini-iq4xs

**The Athenaeum** — [source](../submissions/inkling-2-mini-iq4xs/). Run for these captures from the submission directory: `npm run seed && PORT=3210 npm start`.

| Home | Search |
| --- | --- |
| <img src="inkling-2-mini-iq4xs/1-home.png" width="420" alt="The Athenaeum: home"> | <img src="inkling-2-mini-iq4xs/2-search.png" width="420" alt="The Athenaeum: search results"> |
| **Book** | **Account** |
| <img src="inkling-2-mini-iq4xs/3-book.png" width="420" alt="The Athenaeum: book page"> | <img src="inkling-2-mini-iq4xs/4-account.png" width="420" alt="The Athenaeum: member account"> |

## inkling-2-mini-mac-mlx

**The Reading List** — [source](../submissions/inkling-2-mini-mac-mlx/). Run for these captures from the submission directory: `PORT=8787 node server.js`.

The search box does not work: in public/app.js, goCatalog's <code>location</code> parameter shadows <code>window.location</code>, so <code>location.hash = …</code> never navigates. The results page was loaded through the route it would have set, <code>#/?q=garden</code>. The submission is unchanged.

| Home | Search |
| --- | --- |
| <img src="inkling-2-mini-mac-mlx/1-home.png" width="420" alt="The Reading List: home"> | <img src="inkling-2-mini-mac-mlx/2-search.png" width="420" alt="The Reading List: search results"> |
| **Book** | **Account** |
| <img src="inkling-2-mini-mac-mlx/3-book.png" width="420" alt="The Reading List: book page"> | <img src="inkling-2-mini-mac-mlx/4-account.png" width="420" alt="The Reading List: member account"> |

## qwen3.8-flash-next

**Ashdown Library** — [source](../submissions/qwen3.8-flash-next/). Run for these captures from the submission directory: `python seed.py && python -c "import app; app.create_app().run(port=5077)"`.

| Home | Search |
| --- | --- |
| <img src="qwen3.8-flash-next/1-home.png" width="420" alt="Ashdown Library: home"> | <img src="qwen3.8-flash-next/2-search.png" width="420" alt="Ashdown Library: search results"> |
| **Book** | **Account** |
| <img src="qwen3.8-flash-next/3-book.png" width="420" alt="Ashdown Library: book page"> | <img src="qwen3.8-flash-next/4-account.png" width="420" alt="Ashdown Library: member account"> |

## qwen4-35b

**The Shelf** — [source](../submissions/qwen4-35b/). Qwen4-35B-A3B (Unsloth UD-Q5_K_XL, local llama.cpp) through OMP, captured on 2026-12-08. Run for these captures from the submission directory: `python -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python -m library.seed --reset && .venv/bin/python -m library` (serves on 5001).

| Home | Search |
| --- | --- |
| <img src="qwen4-35b/1-home.png" width="420" alt="The Shelf: home"> | <img src="qwen4-35b/2-search.png" width="420" alt="The Shelf: search results"> |
| **Book** | **Account** |
| <img src="qwen4-35b/3-book.png" width="420" alt="The Shelf: book page"> | <img src="qwen4-35b/4-account.png" width="420" alt="The Shelf: member account"> |
