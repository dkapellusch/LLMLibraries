# Ashdown Library

A private lending library for a collection of rare books. Members browse and
search 5,000 catalogued volumes held across five rooms, reserve copies, wait
their turn in per-room queues, return and renew loans, and leave ratings and
notes for one another.

Stack: Python 3, Flask, SQLite. No JavaScript; server-rendered templates, one
stylesheet.

## Setup

```
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python seed.py        # rebuilds library.db from scratch (deterministic)
.venv/bin/python app.py         # serves on http://127.0.0.1:5000
```

`library.db` ships seeded. `python seed.py` recreates it: 5 rooms, 12 members,
5,000 titles (public-domain classics plus a generated back-stock), ~8,200
copies, loans, queues, and reviews.

Demo login: `eleanor@ashdown.example` / `bookshelf` — she has an overdue loan,
a live queue place, and returned history. New members can register at `/join`.

## Tests

```
.venv/bin/python -m pytest tests/ -q
```

16 tests cover registration and login, catalog search/filter/pagination,
instant loans, queueing and positions, hand-off on return, renewal limits and
blocks, the four-title member cap, one-review-per-member, reservation
withdrawal.

## How lending works

- Every copy lives in exactly one room; a title may be held in several.
- Reserving an on-shelf copy borrows it immediately (28 days).
- Otherwise the member joins that room's queue, first-come, by position.
- Returning hands the copy to the oldest waiting member at that room, if any;
  otherwise it is shelved.
- Loans renew twice; a renewal is refused while anyone waits for the title at
  that room. Members may hold at most four volumes at a time.

## Layout

```
app.py            schema, lending rules, all routes
seed.py           deterministic seed data
templates/        base, home, catalogue, book, my-library, login, join
static/style.css  the entire visual language
tests/test_app.py the suite
```

## Design notes

Warm paper palette (`#f4efe6` on ink), a single oxblood accent, Palatino-class
serif throughout, hairline rules instead of cards, small-caps section labels,
generous measure and spacing. Nothing decorative: the catalogue rows, room
tables, and queues carry the whole page.
