"""Library rules: loans, reservations, queues, renewals, reviews.

Plain functions over a sqlite3 connection. Mutations raise LibraryError
with a member-facing message on refusal, and commit on success.
"""

from datetime import date, timedelta

LOAN_DAYS = 21        # standard loan period
RENEW_DAYS = 14       # extension granted per renewal
MAX_RENEWALS = 2      # extensions allowed per loan
MAX_LOANS = 5         # titles a member may hold at once

# A copy is "on the shelf" when no loan is active on it and no
# reservation holds it for pickup.
_ON_SHELF = """
    SELECT c.id, c.location_id, c.shelf
    FROM copies c
    WHERE c.book_id = ?
      AND NOT EXISTS (SELECT 1 FROM loans l
                      WHERE l.copy_id = c.id AND l.returned_on IS NULL)
      AND NOT EXISTS (SELECT 1 FROM reservations r
                      WHERE r.copy_id = c.id AND r.state = 'ready')
"""


class LibraryError(Exception):
    """A rule was broken; the message is safe to show a member."""


def _today():
    return date.today().isoformat()


# ---------------------------------------------------------------- queries

def on_shelf_copies(db, book_id):
    return db.execute(_ON_SHELF + " ORDER BY c.location_id, c.id", (book_id,)).fetchall()


def copy_is_on_shelf(db, copy_id):
    row = db.execute(
        """SELECT 1 FROM copies c WHERE c.id = ?
           AND NOT EXISTS (SELECT 1 FROM loans l
                           WHERE l.copy_id = c.id AND l.returned_on IS NULL)
           AND NOT EXISTS (SELECT 1 FROM reservations r
                           WHERE r.copy_id = c.id AND r.state = 'ready')""",
        (copy_id,),
    ).fetchone()
    return row is not None


def active_loan(db, member_id, book_id):
    return db.execute(
        """SELECT l.id, l.due_on FROM loans l JOIN copies c ON c.id = l.copy_id
           WHERE l.member_id = ? AND c.book_id = ? AND l.returned_on IS NULL""",
        (member_id, book_id),
    ).fetchone()


def reservation_for(db, member_id, book_id):
    return db.execute(
        "SELECT * FROM reservations WHERE member_id = ? AND book_id = ?",
        (member_id, book_id),
    ).fetchone()


def queue_position(db, book_id, member_id):
    """1-based position in the queue, or None if not queued."""
    row = db.execute(
        "SELECT created_on, id FROM reservations WHERE book_id = ? AND member_id = ?",
        (book_id, member_id),
    ).fetchone()
    if row is None:
        return None
    return db.execute(
        """SELECT COUNT(*) FROM reservations
           WHERE book_id = ? AND state = 'queued'
             AND (created_on < ? OR (created_on = ? AND id <= ?))""",
        (book_id, row["created_on"], row["created_on"], row["id"]),
    ).fetchone()[0]


def holdings(db, book_id):
    """Every copy of a book with its live status, grouped by location."""
    rows = db.execute(
        """SELECT l.name AS location,
                  EXISTS (SELECT 1 FROM loans x
                          WHERE x.copy_id = c.id AND x.returned_on IS NULL) AS on_loan,
                  EXISTS (SELECT 1 FROM reservations r
                          WHERE r.copy_id = c.id AND r.state = 'ready') AS reserved
           FROM copies c JOIN locations l ON l.id = c.location_id
           WHERE c.book_id = ?
           ORDER BY l.name""",
        (book_id,),
    ).fetchall()
    grouped = {}
    for row in rows:
        entry = grouped.setdefault(row["location"], {"name": row["location"], "total": 0, "shelf": 0})
        entry["total"] += 1
        if not row["on_loan"] and not row["reserved"]:
            entry["shelf"] += 1
    return list(grouped.values())


def queue_depth(db, book_id):
    return db.execute(
        "SELECT COUNT(*) FROM reservations WHERE book_id = ? AND state = 'queued'",
        (book_id,),
    ).fetchone()[0]


def add_review(db, member_id, book_id, rating, text):
    if db.execute(
        "SELECT 1 FROM reviews WHERE book_id = ? AND member_id = ?", (book_id, member_id)
    ).fetchone():
        raise LibraryError("You have already reviewed this title.")
    db.execute(
        "INSERT INTO reviews (book_id, member_id, rating, text, written_on) VALUES (?,?,?,?,?)",
        (book_id, member_id, rating, text, _today()),
    )
    db.commit()


# -------------------------------------------------------------- mutations

def checkout(db, member_id, copy_id):
    """Borrow a copy directly from the shelf. Returns the due date."""
    copy = db.execute("SELECT * FROM copies WHERE id = ?", (copy_id,)).fetchone()
    if copy is None:
        raise LibraryError("That copy no longer exists.")
    if active_loan(db, member_id, copy["book_id"]):
        title = db.execute("SELECT title FROM books WHERE id = ?", (copy["book_id"],)).fetchone()["title"]
        raise LibraryError(f"You already have \u201c{title}\u201d on loan.")
    held = db.execute(
        "SELECT COUNT(*) FROM loans WHERE member_id = ? AND returned_on IS NULL",
        (member_id,),
    ).fetchone()[0]
    if held >= MAX_LOANS:
        raise LibraryError(f"The lending limit is {MAX_LOANS} titles at a time.")
    if not copy_is_on_shelf(db, copy_id):
        raise LibraryError("That copy is no longer on the shelf.")
    today = date.today()
    due = (today + timedelta(days=LOAN_DAYS)).isoformat()
    db.execute(
        "INSERT INTO loans (copy_id, member_id, borrowed_on, due_on) VALUES (?,?,?,?)",
        (copy_id, member_id, today.isoformat(), due),
    )
    db.commit()
    return due


def borrow_first_available(db, member_id, book_id):
    copies = on_shelf_copies(db, book_id)
    if not copies:
        raise LibraryError("No copies are on the shelf right now \u2014 reserve instead.")
    return checkout(db, member_id, copies[0]["id"])


def reserve(db, member_id, book_id):
    """Hold a copy if one is free, otherwise join the queue.

    Returns 'ready' or 'queued'.
    """
    if active_loan(db, member_id, book_id):
        raise LibraryError("You already have this title on loan.")
    if reservation_for(db, member_id, book_id):
        raise LibraryError("You already have a reservation for this title.")
    copies = on_shelf_copies(db, book_id)
    state = "ready" if copies else "queued"
    copy_id = copies[0]["id"] if copies else None
    db.execute(
        """INSERT INTO reservations (book_id, member_id, copy_id, state, created_on)
           VALUES (?,?,?,?,?)""",
        (book_id, member_id, copy_id, state, _today()),
    )
    db.commit()
    return state


def _promote_next(db, book_id):
    """Offer the next on-shelf copy to the first member in the queue."""
    next_in_queue = db.execute(
        """SELECT id FROM reservations
           WHERE book_id = ? AND state = 'queued'
           ORDER BY created_on, id LIMIT 1""",
        (book_id,),
    ).fetchone()
    if next_in_queue is None:
        return
    copy = db.execute(_ON_SHELF + " ORDER BY c.location_id, c.id LIMIT 1", (book_id,)).fetchone()
    if copy is None:
        return
    db.execute(
        "UPDATE reservations SET state = 'ready', copy_id = ? WHERE id = ?",
        (copy["id"], next_in_queue["id"]),
    )


def return_loan(db, loan_id, member_id):
    loan = db.execute(
        """SELECT l.*, c.book_id FROM loans l JOIN copies c ON c.id = l.copy_id
           WHERE l.id = ? AND l.member_id = ?""",
        (loan_id, member_id),
    ).fetchone()
    if loan is None:
        raise LibraryError("No such loan.")
    if loan["returned_on"]:
        raise LibraryError("That loan has already been returned.")
    db.execute("UPDATE loans SET returned_on = ? WHERE id = ?", (_today(), loan_id))
    _promote_next(db, loan["book_id"])
    db.commit()


def renew(db, loan_id, member_id):
    """Extend a loan, unless other members are waiting for the title."""
    loan = db.execute(
        """SELECT l.*, c.book_id FROM loans l JOIN copies c ON c.id = l.copy_id
           WHERE l.id = ? AND l.member_id = ?""",
        (loan_id, member_id),
    ).fetchone()
    if loan is None or loan["returned_on"]:
        raise LibraryError("No such active loan.")
    if loan["renewals"] >= MAX_RENEWALS:
        raise LibraryError("This loan has had its maximum of renewals.")
    waiting = db.execute(
        "SELECT COUNT(*) FROM reservations WHERE book_id = ? AND state IN ('queued','ready')",
        (loan["book_id"],),
    ).fetchone()[0]
    if waiting:
        raise LibraryError("Other members are waiting for this title, so it cannot be renewed.")
    new_due = (date.fromisoformat(loan["due_on"]) + timedelta(days=RENEW_DAYS)).isoformat()
    db.execute(
        "UPDATE loans SET due_on = ?, renewals = renewals + 1 WHERE id = ?",
        (new_due, loan_id),
    )
    db.commit()
    return new_due


def cancel_reservation(db, reservation_id, member_id):
    res = db.execute(
        "SELECT * FROM reservations WHERE id = ? AND member_id = ?",
        (reservation_id, member_id),
    ).fetchone()
    if res is None:
        raise LibraryError("No such reservation.")
    db.execute("DELETE FROM reservations WHERE id = ?", (reservation_id,))
    if res["state"] == "ready":
        _promote_next(db, res["book_id"])
    db.commit()


def pickup(db, reservation_id, member_id):
    """Collect a held copy: turns a ready reservation into a loan."""
    res = db.execute(
        "SELECT * FROM reservations WHERE id = ? AND member_id = ? AND state = 'ready'",
        (reservation_id, member_id),
    ).fetchone()
    if res is None:
        raise LibraryError("Nothing is waiting for you.")
    held = db.execute(
        "SELECT COUNT(*) FROM loans WHERE member_id = ? AND returned_on IS NULL",
        (member_id,),
    ).fetchone()[0]
    if held >= MAX_LOANS:
        raise LibraryError(f"The lending limit is {MAX_LOANS} titles at a time.")
    if active_loan(db, member_id, res["book_id"]):
        raise LibraryError("You already have this title on loan.")
    today = date.today()
    due = (today + timedelta(days=LOAN_DAYS)).isoformat()
    db.execute(
        "INSERT INTO loans (copy_id, member_id, borrowed_on, due_on) VALUES (?,?,?,?)",
        (res["copy_id"], member_id, today.isoformat(), due),
    )
    db.execute("DELETE FROM reservations WHERE id = ?", (reservation_id,))
    db.commit()
    return due