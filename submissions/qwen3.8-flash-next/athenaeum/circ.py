"""Circulation rules: loans, holds, queues, renewals, returns.

Every mutation runs in a BEGIN IMMEDIATE transaction so the read-check-write
sequences below stay consistent under concurrent requests.
"""

from contextlib import contextmanager
from datetime import date, datetime, timedelta

LOAN_DAYS = 28
MAX_RENEWALS = 2
MAX_OPEN_LOANS = 3
MAX_ACTIVE_HOLDS = 5


class HoldError(Exception):
    """A circulation action was refused; message is safe to show the member."""


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _today():
    return date.today().isoformat()


@contextmanager
def _tx(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        db.rollback()
        raise
    else:
        db.commit()


# -- queries ---------------------------------------------------------------

def open_loan(db, book_id, member_id):
    return db.execute(
        "SELECT * FROM loans WHERE book_id = ? AND member_id = ?"
        " AND returned_at IS NULL",
        (book_id, member_id),
    ).fetchone()


def active_hold(db, book_id, member_id):
    return db.execute(
        "SELECT * FROM holds WHERE book_id = ? AND member_id = ?"
        " AND released_at IS NULL AND satisfied_at IS NULL",
        (book_id, member_id),
    ).fetchone()


def held_copy(db, book_id, member_id):
    return db.execute(
        "SELECT * FROM copies WHERE book_id = ? AND held_for = ?"
        " AND status = 'held'",
        (book_id, member_id),
    ).fetchone()


def queue_length(db, book_id):
    return db.execute(
        "SELECT COUNT(*) FROM holds WHERE book_id = ?"
        " AND released_at IS NULL AND satisfied_at IS NULL",
        (book_id,),
    ).fetchone()[0]


def queue_position(db, hold):
    return db.execute(
        "SELECT COUNT(*) FROM holds WHERE book_id = ?"
        " AND released_at IS NULL AND satisfied_at IS NULL"
        " AND (placed_at, id) < (?, ?)",
        (hold["book_id"], hold["placed_at"], hold["id"]),
    ).fetchone()[0] + 1


# -- queue assignment ------------------------------------------------------

def assign_holds(db, book_id):
    """Hand available copies to the oldest unserved holds; free orphaned ones."""
    db.execute(
        "UPDATE copies SET status = 'available', held_for = NULL"
        " WHERE book_id = ? AND status = 'held' AND held_for NOT IN"
        " (SELECT member_id FROM holds WHERE book_id = ?"
        "   AND released_at IS NULL AND satisfied_at IS NULL)",
        (book_id, book_id),
    )
    holds = db.execute(
        "SELECT h.id, h.member_id FROM holds h"
        " WHERE h.book_id = ? AND h.released_at IS NULL AND h.satisfied_at IS NULL"
        " ORDER BY h.placed_at, h.id",
        (book_id,),
    ).fetchall()
    for hold in holds:
        if held_copy(db, book_id, hold["member_id"]):
            continue
        copy = db.execute(
            "SELECT id FROM copies WHERE book_id = ? AND status = 'available'"
            " ORDER BY id LIMIT 1",
            (book_id,),
        ).fetchone()
        if not copy:
            break
        db.execute(
            "UPDATE copies SET status = 'held', held_for = ? WHERE id = ?",
            (hold["member_id"], copy["id"]),
        )
        book = db.execute(
            "SELECT b.title, b.author, l.name AS loc FROM books b"
            " JOIN locations l ON l.id = b.location_id WHERE b.id = ?",
            (book_id,),
        ).fetchone()
        db.execute(
            "INSERT INTO notices (member_id, body, created_at) VALUES (?, ?, ?)",
            (
                hold["member_id"],
                f"“{book['title']}” by {book['author']} — a copy is set aside"
                f" for you at {book['loc']}.",
                _now(),
            ),
        )


# -- mutations ---------------------------------------------------------------

def place_hold(db, book_id, member_id):
    with _tx(db):
        if open_loan(db, book_id, member_id):
            raise HoldError("You already have this title out. Return or renew it first.")
        if active_hold(db, book_id, member_id):
            raise HoldError("You are already in the queue for this title.")
        queued = db.execute(
            "SELECT COUNT(*) FROM holds WHERE member_id = ?"
            " AND released_at IS NULL AND satisfied_at IS NULL",
            (member_id,),
        ).fetchone()[0]
        if queued >= MAX_ACTIVE_HOLDS:
            raise HoldError(
                f"{MAX_ACTIVE_HOLDS} queued titles is the limit. Release one first."
            )
        position = queue_length(db, book_id) + 1
        db.execute(
            "INSERT INTO holds (book_id, member_id, placed_at) VALUES (?, ?, ?)",
            (book_id, member_id, _now()),
        )
        assign_holds(db, book_id)
        return position


def release_hold(db, hold_id, member_id):
    with _tx(db):
        hold = db.execute(
            "SELECT * FROM holds WHERE id = ? AND member_id = ?"
            " AND released_at IS NULL",
            (hold_id, member_id),
        ).fetchone()
        if not hold:
            raise HoldError("That reservation no longer stands.")
        db.execute(
            "UPDATE holds SET released_at = ? WHERE id = ?", (_now(), hold_id)
        )
        assign_holds(db, hold["book_id"])


def claim(db, book_id, member_id):
    """Check out a copy: a copy held for the member, else any available one."""
    with _tx(db):
        copy = held_copy(db, book_id, member_id)
        if copy:
            hold = active_hold(db, book_id, member_id)
            if hold:
                db.execute(
                    "UPDATE holds SET satisfied_at = ? WHERE id = ?",
                    (_now(), hold["id"]),
                )
        else:
            open_loans = db.execute(
                "SELECT COUNT(*) FROM loans WHERE member_id = ?"
                " AND returned_at IS NULL",
                (member_id,),
            ).fetchone()[0]
            if open_loans >= MAX_OPEN_LOANS:
                raise HoldError(
                    f"{MAX_OPEN_LOANS} titles is the borrowing limit."
                    " Return one to borrow another."
                )
            copy = db.execute(
                "SELECT * FROM copies WHERE book_id = ? AND status = 'available'"
                " ORDER BY id LIMIT 1",
                (book_id,),
            ).fetchone()
            if not copy:
                raise HoldError("Every copy is out. Join the queue instead.")
            db.execute(
                "UPDATE holds SET released_at = ? WHERE book_id = ? AND member_id = ?"
                " AND released_at IS NULL AND satisfied_at IS NULL",
                (_now(), book_id, member_id),
            )
        due = (date.fromisoformat(_today()) + timedelta(days=LOAN_DAYS)).isoformat()
        cur = db.execute(
            "INSERT INTO loans (book_id, copy_id, member_id, due) VALUES (?, ?, ?, ?)",
            (book_id, copy["id"], member_id, due),
        )
        db.execute(
            "UPDATE copies SET status = 'checked_out', held_for = NULL,"
            " loan_id = ? WHERE id = ?",
            (cur.lastrowid, copy["id"]),
        )
        return due


def return_loan(db, loan_id, member_id=None):
    with _tx(db):
        clause = "AND member_id = ?" if member_id is not None else ""
        args = (loan_id, member_id) if member_id is not None else (loan_id,)
        loan = db.execute(
            f"SELECT * FROM loans WHERE id = ? {clause} AND returned_at IS NULL",
            args,
        ).fetchone()
        if not loan:
            raise HoldError("That loan was already returned.")
        db.execute(
            "UPDATE loans SET returned_at = ? WHERE id = ?", (_now(), loan_id)
        )
        db.execute(
            "UPDATE copies SET status = 'available', loan_id = NULL,"
            " held_for = NULL WHERE id = ?",
            (loan["copy_id"],),
        )
        assign_holds(db, loan["book_id"])


def renew_loan(db, loan_id, member_id):
    with _tx(db):
        loan = db.execute(
            "SELECT * FROM loans WHERE id = ? AND member_id = ?"
            " AND returned_at IS NULL",
            (loan_id, member_id),
        ).fetchone()
        if not loan:
            raise HoldError("No such open loan.")
        if loan["renewals"] >= MAX_RENEWALS:
            raise HoldError(
                f"A loan renews {MAX_RENEWALS} times at most."
                " Return the volume to borrow it again."
            )
        if loan["due"] < _today():
            raise HoldError("An overdue loan cannot be renewed.")
        if queue_length(db, loan["book_id"]) > 0:
            raise HoldError("Another member waits for this title. Bring it back on time.")
        base = max(loan["due"], _today())
        due = (date.fromisoformat(base) + timedelta(days=LOAN_DAYS)).isoformat()
        db.execute(
            "UPDATE loans SET due = ?, renewals = renewals + 1 WHERE id = ?",
            (due, loan_id),
        )
        return due
