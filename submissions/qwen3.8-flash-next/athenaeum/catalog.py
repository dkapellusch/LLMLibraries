import sqlite3

from flask import (
    Blueprint,
    abort,
    flash,
    redirect,
    render_template,
    request,
    url_for,
)

from . import db
from .auth import current_user, login_required
from .circ import (
    HoldError,
    claim,
    held_copy,
    open_loan,
    active_hold,
    place_hold,
    queue_length,
    queue_position,
    release_hold,
    renew_loan,
    return_loan,
)

bp = Blueprint("catalog", __name__)

PAGE_SIZE = 24
SORTS = {
    "recent": "b.id DESC",
    "title": "b.title COLLATE NOCASE, b.year",
    "author": "b.author COLLATE NOCASE, b.year",
    "year": "b.year DESC, b.title",
}


def _books_query(args):
    where, params = ["1"], []
    if q := args.get("q", "").strip():
        where.append("(b.title LIKE ? OR b.author LIKE ?)")
        params += [f"%{q}%", f"%{q}%"]
    if subject := args.get("subject", "").strip():
        where.append("b.subject = ?")
        params.append(subject)
    if location := args.get("location", "").strip():
        where.append("b.location_id = ?")
        params.append(location)
    if args.get("avail") == "1":
        where.append(
            "EXISTS (SELECT 1 FROM copies c WHERE c.book_id = b.id"
            " AND c.status = 'available')"
        )
    return " AND ".join(where), params


@bp.route("/")
def index():
    featured = db.query(
        "SELECT b.*, (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id"
        " AND c.status = 'available') AS free,"
        " (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS copies"
        " FROM books b"
        " WHERE b.rarity = 'rare' ORDER BY (b.id % 17), b.title LIMIT 6"
    )
    subjects = db.query(
        "SELECT subject, COUNT(*) AS n FROM books GROUP BY subject"
        " ORDER BY n DESC, subject"
    )
    stats = {
        "books": db.scalar("SELECT COUNT(*) FROM books"),
        "copies": db.scalar("SELECT COUNT(*) FROM copies"),
        "locations": db.scalar("SELECT COUNT(*) FROM locations"),
    }
    return render_template("index.html", featured=featured, subjects=subjects, stats=stats)


@bp.route("/catalog")
def catalog():
    args = request.args
    where, params = _books_query(args)
    sort = SORTS.get(args.get("sort", "recent"), SORTS["recent"])
    total = db.query(
        f"SELECT COUNT(*) FROM books b WHERE {where}", *params, one=True
    )[0]
    pages = max(1, -(-total // PAGE_SIZE))
    page = min(max(1, args.get("page", type=int) or 1), pages)
    books = db.query(
        f"SELECT b.*, (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id"
        f" AND c.status = 'available') AS free,"
        f" (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS copies"
        f" FROM books b WHERE {where} ORDER BY {sort} LIMIT ? OFFSET ?",
        *params,
        PAGE_SIZE,
        (page - 1) * PAGE_SIZE,
    )
    qs = {k: v for k, v in args.items()
          if k in {"q", "subject", "location", "avail", "sort"} and v}

    def link(**changes):
        d = dict(qs)
        for k, v in changes.items():
            if v in (None, ""):
                d.pop(k, None)
            else:
                d[k] = str(v)
        return url_for("catalog.catalog", **d)

    prev_url = link(page=page - 1) if page > 1 else None
    next_url = link(page=page + 1) if page < pages else None
    facets = {
        "subjects": db.query(
            "SELECT subject, COUNT(*) AS n FROM books GROUP BY subject"
            " ORDER BY subject"
        ),
    }
    return render_template("catalog.html", books=books, total=total, page=page,
                           pages=pages, facets=facets, prev_url=prev_url,
                           next_url=next_url, link=link)


@bp.route("/book/<int:book_id>")
def book(book_id):
    b = db.query(
        "SELECT b.*, l.name AS location_name, l.address, l.hours,"
        " (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id"
        "   AND c.status = 'available') AS free,"
        " (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS copies"
        " FROM books b JOIN locations l ON l.id = b.location_id"
        " WHERE b.id = ?",
        book_id,
        one=True,
    )
    if not b:
        abort(404)
    reviews = db.query(
        "SELECT r.*, m.name AS member FROM reviews r"
        " JOIN members m ON m.id = r.member_id"
        " WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 30",
        book_id,
    )
    rating = db.query(
        "SELECT ROUND(AVG(rating), 1) AS avg, COUNT(*) AS n FROM reviews"
        " WHERE book_id = ?",
        book_id,
        one=True,
    )
    state = None
    if user := current_user():
        hold = active_hold(db.get_db(), book_id, user["id"])
        state = {
            "hold": hold,
            "position": queue_position(db.get_db(), hold) if hold else None,
            "collect": bool(held_copy(db.get_db(), book_id, user["id"])),
            "loan": open_loan(db.get_db(), book_id, user["id"]),
            "reviewed": db.query(
                "SELECT id FROM reviews WHERE book_id = ? AND member_id = ?",
                book_id,
                user["id"],
                one=True,
            ),
        }
    queue = queue_length(db.get_db(), book_id)
    return render_template("book.html", book=b, reviews=reviews, rating=rating,
                           state=state, queue=queue)


# -- circulation -------------------------------------------------------------

def _book_or_404(book_id):
    if not db.query("SELECT id FROM books WHERE id = ?", book_id, one=True):
        abort(404)


@bp.post("/book/<int:book_id>/hold")
@login_required
def place(book_id):
    _book_or_404(book_id)
    try:
        position = place_hold(db.get_db(), book_id, current_user()["id"])
        flash(f"You are #{position} in the queue for this title.")
    except HoldError as e:
        flash(str(e))
    return redirect(url_for("catalog.book", book_id=book_id))


@bp.post("/book/<int:book_id>/claim")
@login_required
def collect(book_id):
    _book_or_404(book_id)
    try:
        due = claim(db.get_db(), book_id, current_user()["id"])
        flash(f"Taken out. Due back {due}.")
    except HoldError as e:
        flash(str(e))
    return redirect(url_for("catalog.book", book_id=book_id))


@bp.post("/book/<int:book_id>/unhold")
@login_required
def unhold(book_id):
    hold = active_hold(db.get_db(), book_id, current_user()["id"])
    if not hold:
        abort(404)
    try:
        release_hold(db.get_db(), hold["id"], current_user()["id"])
        flash("Reservation released.")
    except HoldError as e:
        flash(str(e))
    return redirect(url_for("catalog.book", book_id=book_id))


@bp.post("/book/<int:book_id>/review")
@login_required
def review(book_id):
    _book_or_404(book_id)
    body = request.form.get("body", "").strip()
    rating = request.form.get("rating", type=int) or 0
    if not (1 <= rating <= 5):
        flash("Choose a rating from 1 to 5.")
    elif len(body) < 10 or len(body) > 1200:
        flash("Reviews run from 10 to 1,200 characters.")
    else:
        try:
            db.get_db().execute(
                "INSERT INTO reviews (book_id, member_id, rating, body, created_at)"
                " VALUES (?, ?, ?, ?, datetime('now'))",
                (book_id, current_user()["id"], rating, body),
            )
            db.get_db().commit()
            flash("Review recorded. Thank you.")
        except sqlite3.IntegrityError:
            flash("You have already reviewed this title.")
    return redirect(url_for("catalog.book", book_id=book_id))


@bp.post("/loan/<int:loan_id>/renew")
@login_required
def renew(loan_id):
    try:
        due = renew_loan(db.get_db(), loan_id, current_user()["id"])
        flash(f"Renewed. New due date {due}.")
    except HoldError as e:
        flash(str(e))
    return redirect(url_for("catalog.account"))


@bp.post("/loan/<int:loan_id>/return")
@login_required
def return_copy(loan_id):
    try:
        return_loan(db.get_db(), loan_id, current_user()["id"])
        flash("Returned, thank you.")
    except HoldError as e:
        flash(str(e))
    return redirect(url_for("catalog.account"))


# -- account -------------------------------------------------------------------

@bp.route("/account")
@login_required
def account():
    uid = current_user()["id"]
    loans = db.query(
        "SELECT lo.*, b.title, b.author, b.id AS book_id, l.name AS location"
        " FROM loans lo JOIN books b ON b.id = lo.book_id"
        " JOIN locations l ON l.id = b.location_id"
        " WHERE lo.member_id = ? AND lo.returned_at IS NULL"
        " ORDER BY lo.due, b.title",
        uid,
    )
    holds = db.query(
        "SELECT h.*, b.id AS book_id, b.title, b.author,"
        " (SELECT COUNT(*) FROM holds h2 WHERE h2.book_id = h.book_id"
        "   AND h2.released_at IS NULL AND h2.satisfied_at IS NULL"
        "   AND (h2.placed_at, h2.id) < (h.placed_at, h.id)) + 1 AS position,"
        " EXISTS (SELECT 1 FROM copies c WHERE c.book_id = h.book_id"
        "   AND c.held_for = h.member_id AND c.status = 'held') AS ready"
        " FROM holds h"
        " JOIN books b ON b.id = h.book_id"
        " WHERE h.member_id = ? AND h.released_at IS NULL"
        " AND h.satisfied_at IS NULL ORDER BY h.placed_at",
        uid,
    )
    history = db.query(
        "SELECT lo.*, b.title, b.author FROM loans lo JOIN books b ON"
        " b.id = lo.book_id WHERE lo.member_id = ? AND lo.returned_at IS NOT NULL"
        " ORDER BY lo.returned_at DESC LIMIT 6",
        uid,
    )
    notices = db.query(
        "SELECT * FROM notices WHERE member_id = ? ORDER BY created_at DESC"
        " LIMIT 10",
        uid,
    )
    db.get_db().execute(
        "UPDATE notices SET read_at = datetime('now') WHERE member_id = ?"
        " AND read_at IS NULL",
        (uid,),
    )
    db.get_db().commit()
    return render_template("account.html", loans=loans, holds=holds,
                           history=history, notices=notices)
