from datetime import date, timedelta

import pytest

from athenaeum import circ
from conftest import add_book, add_member


def loans_of(db, member_id):
    return db.execute(
        "SELECT * FROM loans WHERE member_id = ? AND returned_at IS NULL", (member_id,)
    ).fetchall()


def copy_state(db, book_id):
    return db.execute(
        "SELECT * FROM copies WHERE book_id = ? ORDER BY id", (book_id,)
    ).fetchall()


def test_claim_borrows_copy_and_sets_due(db):
    book = add_book(db, copies=1)
    m = add_member(db, "Borrower One")
    due = circ.claim(db, book, m)
    assert due == (date.today() + timedelta(days=circ.LOAN_DAYS)).isoformat()
    assert len(loans_of(db, m)) == 1
    copy = copy_state(db, book)[0]
    assert copy["status"] == "checked_out"
    assert copy["loan_id"] is not None


def test_loan_limit_enforced(db):
    m = add_member(db, "Greedy")
    for i in range(circ.MAX_OPEN_LOANS):
        circ.claim(db, add_book(db, title=f"Vol {i}"), m)
    with pytest.raises(circ.HoldError):
        circ.claim(db, add_book(db, title="One too many"), m)


def test_hold_positions_and_dedupe(db):
    book = add_book(db, copies=1)
    holder = add_member(db, "Holder")
    first, second = add_member(db, "First"), add_member(db, "Second")
    circ.claim(db, book, holder)
    assert circ.place_hold(db, book, first) == 1
    assert circ.place_hold(db, book, second) == 2
    with pytest.raises(circ.HoldError):
        circ.place_hold(db, book, first)


def test_hold_blocked_while_loan_open_on_same_book(db):
    book = add_book(db)
    m = add_member(db, "Borrower")
    circ.claim(db, book, m)
    with pytest.raises(circ.HoldError):
        circ.place_hold(db, book, m)


def test_hold_limit_enforced(db):
    m = add_member(db, "Collector")
    for i in range(circ.MAX_ACTIVE_HOLDS):
        book = add_book(db, title=f"Queued {i}")
        other = add_member(db, f"Lender {i}")
        circ.claim(db, book, other)
        circ.place_hold(db, book, m)
    extra = add_book(db, title="Sixth")
    other = add_member(db, "Other lender")
    circ.claim(db, extra, other)
    with pytest.raises(circ.HoldError):
        circ.place_hold(db, extra, m)


def test_return_passes_copy_down_the_queue(db):
    book = add_book(db, copies=2)
    one, two = add_member(db, "One"), add_member(db, "Two")
    waiter, next_in_line = add_member(db, "Waiter"), add_member(db, "Next")
    circ.claim(db, book, one)
    circ.claim(db, book, two)
    circ.place_hold(db, book, waiter)
    circ.place_hold(db, book, next_in_line)

    first_loan = loans_of(db, one)[0]
    circ.return_loan(db, first_loan["id"], one)

    held = [c for c in copy_state(db, book) if c["status"] == "held"]
    assert len(held) == 1 and held[0]["held_for"] == waiter

    notice = db.execute(
        "SELECT body FROM notices WHERE member_id = ?", (waiter,)
    ).fetchone()
    assert notice and "set aside for you" in notice["body"]

    # the waiter collects: hold becomes satisfied, loan opens
    due = circ.claim(db, book, waiter)
    assert due > date.today().isoformat()
    hold = db.execute(
        "SELECT * FROM holds WHERE member_id = ? AND book_id = ?", (waiter, book)
    ).fetchone()
    assert hold["satisfied_at"] is not None

    # the second return goes to the next in line
    second_loan = loans_of(db, two)[0]
    circ.return_loan(db, second_loan["id"], two)
    held = [c for c in copy_state(db, book) if c["status"] == "held"]
    assert len(held) == 1 and held[0]["held_for"] == next_in_line


def test_return_of_returned_loan_raises(db):
    book = add_book(db)
    m = add_member(db, "Returner")
    due = circ.claim(db, book, m)
    loan = loans_of(db, m)[0]
    circ.return_loan(db, loan["id"], m)
    assert len(loans_of(db, m)) == 0
    with pytest.raises(circ.HoldError):
        circ.return_loan(db, loan["id"], m)


def test_release_hold_frees_copy_for_next_member(db):
    book = add_book(db, copies=1)
    holder = add_member(db, "Holder")
    first, second = add_member(db, "First out"), add_member(db, "Second out")
    circ.claim(db, book, holder)
    h1 = circ.active_hold(db, book, first)  # not placed yet -> None
    assert h1 is None
    circ.place_hold(db, book, first)
    circ.place_hold(db, book, second)
    circ.return_loan(db, loans_of(db, holder)[0]["id"], holder)

    held = [c for c in copy_state(db, book) if c["status"] == "held"]
    assert held[0]["held_for"] == first

    hold = circ.active_hold(db, book, first)
    circ.release_hold(db, hold["id"], first)
    held = [c for c in copy_state(db, book) if c["status"] == "held"]
    assert len(held) == 1 and held[0]["held_for"] == second


def test_renew_allowed_twice_only(db):
    book = add_book(db)
    m = add_member(db, "Renewer")
    due0 = circ.claim(db, book, m)
    due1 = circ.renew_loan(db, loans_of(db, m)[0]["id"], m)
    assert due1 > due0
    loan = loans_of(db, m)[0]
    assert loan["renewals"] == 1
    due2 = circ.renew_loan(db, loan["id"], m)
    assert loans_of(db, m)[0]["renewals"] == 2
    with pytest.raises(circ.HoldError):
        circ.renew_loan(db, loans_of(db, m)[0]["id"], m)


def test_renew_blocked_by_queue(db):
    book = add_book(db, copies=1)
    holder, waiter = add_member(db, "Holder"), add_member(db, "Waiter")
    circ.claim(db, book, holder)
    circ.place_hold(db, book, waiter)
    with pytest.raises(circ.HoldError):
        circ.renew_loan(db, loans_of(db, holder)[0]["id"], holder)


def test_renew_blocked_when_overdue(db):
    book = add_book(db)
    m = add_member(db, "Slow")
    circ.claim(db, book, m)
    db.execute(
        "UPDATE loans SET due = ? WHERE member_id = ?",
        ((date.today() - timedelta(days=3)).isoformat(), m),
    )
    db.commit()
    with pytest.raises(circ.HoldError):
        circ.renew_loan(db, loans_of(db, m)[0]["id"], m)


def test_renew_borrows_from_due_date(db):
    book = add_book(db)
    m = add_member(db, "Early Bird")
    due = circ.claim(db, book, m)
    new_due = circ.renew_loan(db, loans_of(db, m)[0]["id"], m)
    expected = (
        date.fromisoformat(due) + timedelta(days=circ.LOAN_DAYS)
    ).isoformat()
    assert new_due == expected
