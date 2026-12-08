"""HTTP layer: routes, forms, session auth. All rules live in domain.py."""

import re
import secrets
from datetime import date

from flask import (Blueprint, abort, flash, redirect, render_template,
                   request, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash

from . import domain
from .db import get_db

bp = Blueprint("library", __name__)

PER_PAGE = 24
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

SORTS = {
    "title": "title COLLATE NOCASE ASC",
    "author": "author COLLATE NOCASE ASC",
    "oldest": "year ASC, title COLLATE NOCASE ASC",
    "newest": "year DESC, title COLLATE NOCASE ASC",
    "recent": "acquired DESC, id DESC",
}


# ------------------------------------------------------------- utilities

def csrf_token():
    if "_csrf" not in session:
        session["_csrf"] = secrets.token_hex(16)
    return session["_csrf"]


def current_member():
    member_id = session.get("member_id")
    if member_id is None:
        return None
    return get_db().execute(
        "SELECT * FROM members WHERE id = ?", (member_id,)
    ).fetchone()


def login_required(view):
    def wrapped(*args, **kwargs):
        if current_member() is None:
            flash("Please sign in to continue.", "error")
            return redirect(url_for("library.login", next=request.path))
        return view(*args, **kwargs)
    wrapped.__name__ = view.__name__
    return wrapped


def fmt_date(iso):
    return date.fromisoformat(iso).strftime("%d %b %Y")


def _page_arg():
    try:
        return max(1, int(request.args.get("page", 1)))
    except ValueError:
        return 1


def _run(action, *args):
    """Run a domain mutation; flash the error and return (None, msg) on refusal."""
    try:
        return action(*args), None
    except domain.LibraryError as err:
        flash(str(err), "error")
        return None, str(err)


# ----------------------------------------------------------------- pages

@bp.route("/")
def home():
    db = get_db()
    stats = {
        "books": db.execute("SELECT COUNT(*) FROM books").fetchone()[0],
        "copies": db.execute("SELECT COUNT(*) FROM copies").fetchone()[0],
        "locations": db.execute("SELECT COUNT(*) FROM locations").fetchone()[0],
        "members": db.execute("SELECT COUNT(*) FROM members").fetchone()[0],
        "reviews": db.execute("SELECT COUNT(*) FROM reviews").fetchone()[0],
    }
    accessions = db.execute(
        """SELECT b.*,
                  (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS n_copies,
                  (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id
                     AND NOT EXISTS (SELECT 1 FROM loans l
                                     WHERE l.copy_id = c.id AND l.returned_on IS NULL)
                     AND NOT EXISTS (SELECT 1 FROM reservations r
                                     WHERE r.copy_id = c.id AND r.state = 'ready')
                  ) AS n_shelf
           FROM books b ORDER BY b.acquired DESC, b.id DESC LIMIT 6"""
    ).fetchall()
    return render_template("home.html", stats=stats, accessions=accessions)


@bp.route("/catalog")
def catalog():
    db = get_db()
    q = request.args.get("q", "").strip()
    subject = request.args.get("subject", "")
    location = request.args.get("location", "")
    shelf_only = request.args.get("shelf") == "1"
    sort = request.args.get("sort", "title")
    if sort not in SORTS:
        sort = "title"

    where, params = [], []
    if q:
        where.append("(title LIKE ? OR author LIKE ?)")
        params += [f"%{q}%", f"%{q}%"]
    if subject:
        where.append("subject = ?")
        params.append(subject)
    if location:
        where.append(
            """EXISTS (SELECT 1 FROM copies c WHERE c.book_id = books.id
                       AND c.location_id = ?)"""
        )
        params.append(location)
    if shelf_only:
        where.append(
            """EXISTS (SELECT 1 FROM copies c
                       WHERE c.book_id = books.id
                         AND NOT EXISTS (SELECT 1 FROM loans l
                                         WHERE l.copy_id = c.id AND l.returned_on IS NULL)
                         AND NOT EXISTS (SELECT 1 FROM reservations r
                                         WHERE r.copy_id = c.id AND r.state = 'ready'))"""
        )
    clause = (" WHERE " + " AND ".join(where)) if where else ""

    total = db.execute(f"SELECT COUNT(*) FROM books{clause}", params).fetchone()[0]
    pages = max(1, -(-total // PER_PAGE))
    page = min(_page_arg(), pages)
    books = db.execute(
        f"""SELECT books.*,
                   (SELECT COUNT(*) FROM copies c WHERE c.book_id = books.id) AS n_copies,
                   (SELECT COUNT(*) FROM copies c WHERE c.book_id = books.id
                      AND NOT EXISTS (SELECT 1 FROM loans l
                                      WHERE l.copy_id = c.id AND l.returned_on IS NULL)
                      AND NOT EXISTS (SELECT 1 FROM reservations r
                                      WHERE r.copy_id = c.id AND r.state = 'ready')
                   ) AS n_shelf,
                   (SELECT COUNT(*) FROM reservations r
                      WHERE r.book_id = books.id AND r.state = 'queued') AS n_queued
            FROM books{clause}
            ORDER BY {SORTS[sort]}
            LIMIT ? OFFSET ?""",
        params + [PER_PAGE, (page - 1) * PER_PAGE],
    ).fetchall()

    return render_template(
        "catalog.html",
        books=books, q=q, subject=subject, location=location,
        shelf_only=shelf_only, sort=sort,
        subjects=[r["subject"] for r in db.execute(
            "SELECT DISTINCT subject FROM books ORDER BY subject")],
        locations=db.execute("SELECT id, name FROM locations ORDER BY name").fetchall(),
        total=total, page=page, pages=pages,
    )


@bp.route("/book/<int:book_id>")
def book(book_id):
    db = get_db()
    book_row = db.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
    if book_row is None:
        abort(404)

    shelfmark_row = db.execute(
        "SELECT shelf FROM copies WHERE book_id = ? LIMIT 1", (book_id,)
    ).fetchone()

    member = current_member()
    loan = reservation = None
    position = None
    if member:
        loan = domain.active_loan(db, member["id"], book_id)
        reservation = domain.reservation_for(db, member["id"], book_id)
        if reservation and reservation["state"] == "queued":
            position = domain.queue_position(db, book_id, member["id"])

    rating = db.execute(
        "SELECT AVG(rating) AS avg, COUNT(*) AS n FROM reviews WHERE book_id = ?",
        (book_id,),
    ).fetchone()
    reviews = db.execute(
        """SELECT r.*, m.name AS member_name FROM reviews r
           JOIN members m ON m.id = r.member_id
           WHERE r.book_id = ? ORDER BY r.written_on DESC, r.id DESC""",
        (book_id,),
    ).fetchall()
    my_review = None
    if member:
        my_review = db.execute(
            "SELECT * FROM reviews WHERE book_id = ? AND member_id = ?",
            (book_id, member["id"]),
        ).fetchone()

    return render_template(
        "book.html",
        book=book_row,
        holdings=domain.holdings(db, book_id),
        queue_depth=domain.queue_depth(db, book_id),
        on_shelf=len(domain.on_shelf_copies(db, book_id)),
        loan=loan, reservation=reservation, position=position,
        reviews=reviews, my_review=my_review,
        shelfmark=shelfmark_row["shelf"] if shelfmark_row else None,
        rating_avg=rating["avg"], rating_n=rating["n"],
    )


@bp.route("/locations")
def locations():
    db = get_db()
    rows = db.execute(
        """SELECT l.*,
                  (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id) AS n_copies,
                  (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id
                     AND NOT EXISTS (SELECT 1 FROM loans x
                                     WHERE x.copy_id = c.id AND x.returned_on IS NULL)
                     AND NOT EXISTS (SELECT 1 FROM reservations r
                                     WHERE r.copy_id = c.id AND r.state = 'ready')
                  ) AS n_shelf
           FROM locations l ORDER BY l.name"""
    ).fetchall()
    return render_template("locations.html", locations=rows)


@bp.route("/location/<int:location_id>")
def location(location_id):
    db = get_db()
    loc = db.execute("SELECT * FROM locations WHERE id = ?", (location_id,)).fetchone()
    if loc is None:
        abort(404)
    total = db.execute(
        "SELECT COUNT(*) FROM copies WHERE location_id = ?", (location_id,)
    ).fetchone()[0]
    pages = max(1, -(-total // PER_PAGE))
    page = min(_page_arg(), pages)
    rows = db.execute(
        """SELECT b.title, b.author, b.year, b.id AS book_id, MIN(c.shelf) AS shelf,
                  COUNT(*) AS n_copies,
                  SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM loans x
                                            WHERE x.copy_id = c.id AND x.returned_on IS NULL)
                            AND NOT EXISTS (SELECT 1 FROM reservations r
                                            WHERE r.copy_id = c.id AND r.state = 'ready')
                           THEN 1 ELSE 0 END) AS n_shelf
           FROM copies c JOIN books b ON b.id = c.book_id
           WHERE c.location_id = ?
           GROUP BY b.id
           ORDER BY b.title COLLATE NOCASE
           LIMIT ? OFFSET ?""",
        (location_id, PER_PAGE, (page - 1) * PER_PAGE),
    ).fetchall()
    return render_template("location.html", loc=loc, rows=rows,
                           total=total, page=page, pages=pages)


# ----------------------------------------------------------- book actions

@bp.route("/book/<int:book_id>/borrow", methods=["POST"])
@login_required
def borrow(book_id):
    member = current_member()
    due, _ = _run(domain.borrow_first_available, get_db(), member["id"], book_id)
    if due:
        flash(f"Borrowed — due {fmt_date(due)}.", "success")
    return redirect(url_for("library.book", book_id=book_id))


@bp.route("/book/<int:book_id>/reserve", methods=["POST"])
@login_required
def reserve(book_id):
    member = current_member()
    state, _ = _run(domain.reserve, get_db(), member["id"], book_id)
    if state == "ready":
        flash("A copy is being held for you — collect it from your library page.", "success")
    elif state == "queued":
        pos = domain.queue_position(get_db(), book_id, member["id"])
        flash(f"No copies free — you are number {pos} in the queue.", "success")
    return redirect(url_for("library.book", book_id=book_id))


@bp.route("/book/<int:book_id>/review", methods=["POST"])
@login_required
def review(book_id):
    member = current_member()
    rating = request.form.get("rating", "")
    text = request.form.get("text", "").strip()
    if rating not in {"1", "2", "3", "4", "5"} or not text:
        flash("A rating and a few words are both needed.", "error")
    else:
        try:
            domain.add_review(get_db(), member["id"], book_id, int(rating), text)
            flash("Thank you — your review is on the card.", "success")
        except domain.LibraryError as err:
            flash(str(err), "error")
    return redirect(url_for("library.book", book_id=book_id))


# ---------------------------------------------------------------- account

@bp.route("/account")
@login_required
def account():
    db = get_db()
    member = current_member()
    loans = db.execute(
        """SELECT l.id, l.due_on, l.borrowed_on, l.renewals,
                  b.id AS book_id, b.title, b.author, loc.name AS location
           FROM loans l
           JOIN copies c ON c.id = l.copy_id
           JOIN books b ON b.id = c.book_id
           JOIN locations loc ON loc.id = c.location_id
           WHERE l.member_id = ? AND l.returned_on IS NULL
           ORDER BY l.due_on""",
        (member["id"],),
    ).fetchall()
    ready = db.execute(
        """SELECT r.id, b.id AS book_id, b.title, b.author, loc.name AS location
           FROM reservations r
           JOIN books b ON b.id = r.book_id
           JOIN copies c ON c.id = r.copy_id
           JOIN locations loc ON loc.id = c.location_id
           WHERE r.member_id = ? AND r.state = 'ready'
           ORDER BY r.created_on""",
        (member["id"],),
    ).fetchall()
    queued = [dict(row) for row in db.execute(
        """SELECT r.id, r.created_on, b.id AS book_id, b.title, b.author
           FROM reservations r JOIN books b ON b.id = r.book_id
           WHERE r.member_id = ? AND r.state = 'queued'
           ORDER BY r.created_on, r.id""",
        (member["id"],),
    ).fetchall()]
    for row in queued:
        row["position"] = domain.queue_position(db, row["book_id"], member["id"])
    today = date.today().isoformat()
    return render_template("account.html", member=member, loans=loans,
                           ready=ready, queued=queued, today=today)


@bp.route("/loan/<int:loan_id>/return", methods=["POST"])
@login_required
def return_loan(loan_id):
    member = current_member()
    _, err = _run(domain.return_loan, get_db(), loan_id, member["id"])
    if not err:
        flash("Returned — thank you.", "success")
    return redirect(request.referrer or url_for("library.account"))


@bp.route("/loan/<int:loan_id>/renew", methods=["POST"])
@login_required
def renew(loan_id):
    member = current_member()
    due, err = _run(domain.renew, get_db(), loan_id, member["id"])
    if due:
        flash(f"Renewed — now due {fmt_date(due)}.", "success")
    return redirect(request.referrer or url_for("library.account"))


@bp.route("/reservation/<int:reservation_id>/cancel", methods=["POST"])
@login_required
def cancel_reservation(reservation_id):
    member = current_member()
    _, err = _run(domain.cancel_reservation, get_db(), reservation_id, member["id"])
    if not err:
        flash("Reservation cancelled.", "success")
    return redirect(request.referrer or url_for("library.account"))


@bp.route("/reservation/<int:reservation_id>/pickup", methods=["POST"])
@login_required
def pickup(reservation_id):
    member = current_member()
    due, err = _run(domain.pickup, get_db(), reservation_id, member["id"])
    if due:
        flash(f"Collected — due {fmt_date(due)}.", "success")
    return redirect(url_for("library.account"))


# ------------------------------------------------------------------- auth

@bp.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        row = get_db().execute(
            "SELECT * FROM members WHERE email = ?", (email,)
        ).fetchone()
        if row and check_password_hash(row["password_hash"], password):
            session.clear()
            session["member_id"] = row["id"]
            flash(f"Welcome back, {row['name'].split()[0]}.", "success")
            nxt = request.args.get("next", "")
            if nxt.startswith("/"):
                return redirect(nxt)
            return redirect(url_for("library.account"))
        flash("That email and password combination was not recognised.", "error")
    return render_template("login.html")


@bp.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        confirm = request.form.get("confirm", "")
        errors = []
        if not name:
            errors.append("Please give your name.")
        if not EMAIL_RE.match(email):
            errors.append("That email address does not look right.")
        elif get_db().execute("SELECT 1 FROM members WHERE email = ?", (email,)).fetchone():
            errors.append("A membership already exists for that email.")
        if len(password) < 8:
            errors.append("Passwords must be at least 8 characters.")
        if password != confirm:
            errors.append("The passwords do not match.")
        if errors:
            for e in errors:
                flash(e, "error")
            return render_template("register.html", name=name, email=email)
        db = get_db()
        cur = db.execute(
            "INSERT INTO members (name, email, password_hash, card_no, joined) VALUES (?,?,?,?,?)",
            (name, email, generate_password_hash(password), "", date.today().isoformat()),
        )
        card = f"THS-{1000 + cur.lastrowid}"
        db.execute("UPDATE members SET card_no = ? WHERE id = ?", (card, cur.lastrowid))
        db.commit()
        session.clear()
        session["member_id"] = cur.lastrowid
        flash(f"Welcome to the library, {name.split()[0]}. Your card is {card}.", "success")
        return redirect(url_for("library.account"))
    return render_template("register.html", name="", email="")


@bp.route("/logout", methods=["POST"])
def logout():
    session.clear()
    flash("Signed out. The shelves will keep.", "success")
    return redirect(url_for("library.home"))


# ----------------------------------------------------------------- errors

def page_not_found(err):
    return render_template("error.html", code=404,
                           message="That page is not in the catalogue."), 404


def bad_request(err):
    return render_template("error.html", code=400,
                           message="That form could not be verified. Please try again."), 400