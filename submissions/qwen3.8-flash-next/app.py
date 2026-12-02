"""Ashdown Library — a private lending library for rare books."""
import datetime as dt
import os
import re
import sqlite3

from functools import wraps

from flask import (Flask, abort, current_app, flash, g, redirect,
                   render_template, request, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash

LIBRARY_NAME = "Ashdown Library"
LOAN_DAYS = 28
MAX_RENEWALS = 2
MAX_LOANS = 4
PAGE_SIZE = 24

SCHEMA = """
CREATE TABLE locations (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    address TEXT NOT NULL,
    hours   TEXT NOT NULL
);
CREATE TABLE members (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    joined_at     TEXT NOT NULL
);
CREATE TABLE books (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    author      TEXT NOT NULL,
    year        INTEGER NOT NULL,
    subject     TEXT NOT NULL,
    description TEXT NOT NULL
);
CREATE TABLE copies (
    id          INTEGER PRIMARY KEY,
    book_id     INTEGER NOT NULL REFERENCES books(id),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    barcode     TEXT NOT NULL UNIQUE,
    state       TEXT NOT NULL DEFAULT 'available'
                CHECK (state IN ('available', 'on_loan'))
);
CREATE TABLE reservations (
    id          INTEGER PRIMARY KEY,
    book_id     INTEGER NOT NULL REFERENCES books(id),
    member_id   INTEGER NOT NULL REFERENCES members(id),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    joined_at   TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued', 'borrowed', 'cancelled'))
);
CREATE UNIQUE INDEX one_queue_place ON reservations (book_id, member_id, location_id)
    WHERE status = 'queued';
CREATE TABLE loans (
    id          INTEGER PRIMARY KEY,
    copy_id     INTEGER NOT NULL REFERENCES copies(id),
    book_id     INTEGER NOT NULL REFERENCES books(id),
    member_id   INTEGER NOT NULL REFERENCES members(id),
    location_id INTEGER NOT NULL REFERENCES locations(id),
    since       TEXT NOT NULL,
    due         TEXT NOT NULL,
    renewals    INTEGER NOT NULL DEFAULT 0,
    returned_at TEXT
);
CREATE TABLE reviews (
    id         INTEGER PRIMARY KEY,
    book_id    INTEGER NOT NULL REFERENCES books(id),
    member_id  INTEGER NOT NULL REFERENCES members(id),
    rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (book_id, member_id)
);
"""

EMAIL_RE = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


# --------------------------------------------------------------------------- db

def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def init_db(db):
    db.executescript(SCHEMA)


def get_db():
    if "db" not in g:
        g.db = connect(current_app.config["DB_PATH"])
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


def q(sql, args=(), one=False):
    rows = get_db().execute(sql, args).fetchall()
    return (rows[0] if rows and one else None) if one else rows


def now():
    return dt.datetime.now(dt.UTC).replace(tzinfo=None)


def today():
    return now().date()


# ------------------------------------------------------------------- lending

def place_reservation(member_id, book_id, location_id):
    """Put a member in the queue, or issue a loan if a copy is on the shelf.

    Returns (ok, message).
    """
    db = get_db()
    if q("SELECT 1 FROM reservations WHERE book_id=? AND member_id=? AND location_id=? AND status='queued'",
         (book_id, member_id, location_id), one=True):
        return False, "You are already in the queue at this location."
    open_loans = q(
        "SELECT COUNT(*) FROM loans WHERE member_id=? AND returned_at IS NULL",
        (member_id,), one=True)[0]
    if open_loans >= MAX_LOANS:
        return False, f"Members may hold at most {MAX_LOANS} volumes at a time."
    copy = q("SELECT * FROM copies WHERE book_id=? AND location_id=? AND state='available' LIMIT 1",
             (book_id, location_id), one=True)
    ts = now().isoformat(timespec="seconds")
    loc = q("SELECT name FROM locations WHERE id=?", (location_id,), one=True)
    if loc is None:
        abort(404)
    if copy is None:
        cur = db.execute("INSERT INTO reservations (book_id, member_id, location_id, joined_at) VALUES (?,?,?,?)",
                         (book_id, member_id, location_id, ts))
        db.commit()
        pos = queue_position(book_id, location_id, cur.lastrowid)
        return True, f"Added to the queue at {loc['name']} — position {pos}."
    due = (today() + dt.timedelta(days=LOAN_DAYS)).isoformat()
    db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due) VALUES (?,?,?,?,?,?)",
               (copy["id"], book_id, member_id, location_id, ts[:10], due))
    db.execute("UPDATE copies SET state='on_loan' WHERE id=?", (copy["id"],))
    db.commit()
    return True, f"Collected from {loc['name']} — due {nice_date(due)}."


def return_loan(loan_id, member_id=None):
    """Check a loan in; hand the copy to the next queued member if any."""
    db = get_db()
    loan = q("SELECT * FROM loans WHERE id=?", (loan_id,), one=True)
    if loan is None or loan["returned_at"] is not None:
        return False, "This loan has already been returned."
    if member_id is not None and loan["member_id"] != member_id:
        abort(404)
    ts = now().isoformat(timespec="seconds")
    db.execute("UPDATE loans SET returned_at=? WHERE id=?", (ts, loan["id"]))
    next_holder = q("SELECT * FROM reservations WHERE book_id=? AND location_id=? AND status='queued' ORDER BY joined_at, id LIMIT 1",
                    (loan["book_id"], loan["location_id"]), one=True)
    if next_holder:
        due = (today() + dt.timedelta(days=LOAN_DAYS)).isoformat()
        cur = db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due) VALUES (?,?,?,?,?,?)",
                         (loan["copy_id"], loan["book_id"], next_holder["member_id"],
                          loan["location_id"], ts[:10], due))
        db.execute("UPDATE reservations SET status='borrowed' WHERE id=?", (next_holder["id"],))
        db.commit()
        name = q("SELECT name FROM members WHERE id=?", (next_holder["member_id"],), one=True)["name"]
        return True, f"Returned. The copy is held for {name}."
    db.execute("UPDATE copies SET state='available' WHERE id=?", (loan["copy_id"],))
    db.commit()
    return True, "Returned. Thank you."


def renew_loan(loan_id, member_id):
    db = get_db()
    loan = q("SELECT * FROM loans WHERE id=? AND member_id=? AND returned_at IS NULL",
             (loan_id, member_id), one=True)
    if loan is None:
        abort(404)
    if loan["renewals"] >= MAX_RENEWALS:
        return False, "This volume has reached its renewal limit."
    if q("SELECT 1 FROM reservations WHERE book_id=? AND location_id=? AND status='queued' LIMIT 1",
         (loan["book_id"], loan["location_id"]), one=True):
        return False, "Another member is waiting for this title here, so it cannot be renewed."
    due = (dt.date.fromisoformat(loan["due"]) + dt.timedelta(days=LOAN_DAYS)).isoformat()
    db.execute("UPDATE loans SET due=?, renewals=renewals+1 WHERE id=?", (due, loan["id"]))
    db.commit()
    return True, f"Renewed — now due {nice_date(due)}."


def queue_position(book_id, location_id, reservation_id):
    return q(
        """SELECT COUNT(*) + 1 FROM reservations
           WHERE book_id=? AND location_id=? AND status='queued'
             AND (joined_at, id) < (SELECT joined_at, id FROM reservations WHERE id=?)""",
        (book_id, location_id, reservation_id), one=True)[0]


# --------------------------------------------------------------------- auth

def current_member():
    if "uid" in session:
        return q("SELECT * FROM members WHERE id=?", (session["uid"],), one=True)
    return None


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if "uid" not in session:
            return redirect(url_for("login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


# ---------------------------------------------------------------------- views

def create_app(db_path=None, secret=None):
    app = Flask(__name__)
    app.config["DB_PATH"] = db_path or os.environ.get("ASHDOWN_DB",
                                                      os.path.join(os.path.dirname(os.path.abspath(__file__)), "library.db"))
    app.secret_key = secret or os.environ.get("ASHDOWN_SECRET", "dev-secret-change-me")
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    app.jinja_env.filters["date"] = nice_date

    @app.teardown_appcontext
    def close_db(exc):
        db = g.pop("db", None)
        if db:
            db.close()

    @app.context_processor
    def inject():
        return dict(library_name=LIBRARY_NAME, member=current_member())

    @app.route("/")
    def home():
        subjects = q("""SELECT subject, COUNT(*) AS n FROM books
                        GROUP BY subject ORDER BY subject""")
        locations = q("""SELECT l.*, (SELECT COUNT(*) FROM copies c WHERE c.location_id=l.id) AS n
                        FROM locations l ORDER BY name""")
        featured = q("""SELECT b.* FROM books b
                        WHERE b.year < 1650 AND EXISTS (SELECT 1 FROM copies c WHERE c.book_id=b.id)
                        ORDER BY year, b.title COLLATE NOCASE LIMIT 6""")
        return render_template("home.html", subjects=subjects, locations=locations,
                               featured=featured)

    @app.route("/catalog")
    def catalog():
        term = request.args.get("q", "").strip()
        subject = request.args.get("subject", "").strip()
        try:
            page = max(int(request.args.get("page", 1) or 1), 1)
        except ValueError:
            page = 1
        where, args = [], []
        if term:
            where.append("(b.title LIKE ? OR b.author LIKE ?)")
            args += [f"%{term}%", f"%{term}%"]
        if subject:
            where.append("b.subject = ?")
            args.append(subject)
        where_sql = ("WHERE " + " AND ".join(where)) if where else ""
        total = q(f"SELECT COUNT(*) FROM books b {where_sql}", args, one=True)[0]
        pages = max((total + PAGE_SIZE - 1) // PAGE_SIZE, 1)
        page = min(page, pages)
        books = q(f"""SELECT b.*,
                       (SELECT COUNT(*) FROM copies c WHERE c.book_id=b.id AND c.state='available') AS avail,
                       (SELECT COUNT(*) FROM copies c WHERE c.book_id=b.id) AS ncopies,
                       (SELECT ROUND(AVG(r.rating),1) FROM reviews r WHERE r.book_id=b.id) AS rating
                     FROM books b {where_sql}
                     ORDER BY b.title COLLATE NOCASE LIMIT ? OFFSET ?""",
                 args + [PAGE_SIZE, (page - 1) * PAGE_SIZE])
        subjects = q("SELECT DISTINCT subject FROM books ORDER BY subject")
        return render_template("catalog.html", books=books, total=total, page=page,
                               pages=pages, term=term, subject=subject, subjects=subjects)

    @app.route("/book/<int:book_id>")
    def book(book_id):
        b = q("SELECT * FROM books WHERE id=?", (book_id,), one=True)
        if b is None:
            abort(404)
        holdings = q("""SELECT l.id, l.name, l.address,
                          COUNT(c.id) AS n_copies,
                          COUNT(c.id) FILTER (WHERE c.state='available') AS avail,
                          (SELECT COUNT(*) FROM reservations r WHERE r.book_id=? AND r.location_id=l.id AND r.status='queued') AS queue_n
                      FROM locations l LEFT JOIN copies c ON c.location_id=l.id AND c.book_id=?
                      GROUP BY l.id HAVING n_copies > 0 ORDER BY l.name""",
                   (book_id, book_id))
        reviews = q("""SELECT r.*, m.name AS member FROM reviews r
                       JOIN members m ON m.id=r.member_id
                       WHERE r.book_id=? ORDER BY r.created_at DESC LIMIT 20""", (book_id,))
        mine = None
        if member := current_member():
            loan = q("SELECT * FROM loans WHERE book_id=? AND member_id=? AND returned_at IS NULL",
                     (book_id, member["id"]), one=True)
            res = q("SELECT * FROM reservations WHERE book_id=? AND member_id=? AND status='queued'",
                    (book_id, member["id"]), one=True)
            mine = dict(loan=loan, reservation=res,
                        position=queue_position(res["book_id"], res["location_id"], res["id"]) if res else None,
                        reviewed=q("SELECT 1 FROM reviews WHERE book_id=? AND member_id=?",
                                   (book_id, member["id"]), one=True) is not None)
        avg = q("SELECT ROUND(AVG(rating),1), COUNT(*) FROM reviews WHERE book_id=?", (book_id,), one=True)
        return render_template("book.html", book=b, holdings=holdings, reviews=reviews,
                               avg_rating=avg[0], n_reviews=avg[1], mine=mine,
                               today_iso=today().isoformat())

    @app.route("/book/<int:book_id>/reserve", methods=["POST"])
    @login_required
    def reserve(book_id):
        if q("SELECT id FROM books WHERE id=?", (book_id,), one=True) is None:
            abort(404)
        location_id = request.form.get("location_id", "")
        if not location_id.isdigit():
            abort(400)
        ok, msg = place_reservation(session["uid"], book_id, location_id)
        flash(msg, "ok" if ok else "err")
        return redirect(url_for("book", book_id=book_id))

    @app.route("/book/<int:book_id>/review", methods=["POST"])
    @login_required
    def review(book_id):
        if q("SELECT id FROM books WHERE id=?", (book_id,), one=True) is None:
            abort(404)
        if q("SELECT 1 FROM reviews WHERE book_id=? AND member_id=?", (book_id, session["uid"]), one=True):
            flash("You have already reviewed this title.", "err")
            return redirect(url_for("book", book_id=book_id))
        try:
            rating = int(request.form["rating"])
            assert 1 <= rating <= 5
        except (KeyError, ValueError, AssertionError):
            flash("Please choose a rating between 1 and 5.", "err")
            return redirect(url_for("book", book_id=book_id))
        body = request.form.get("body", "").strip()[:1200]
        if not body:
            flash("A review needs a few words.", "err")
            return redirect(url_for("book", book_id=book_id))
        db = get_db()
        db.execute("INSERT INTO reviews (book_id, member_id, rating, body, created_at) VALUES (?,?,?,?,?)",
                   (book_id, session["uid"], rating, body, now().isoformat(timespec="seconds")))
        db.commit()
        flash("Review published. Thank you.", "ok")
        return redirect(url_for("book", book_id=book_id))

    @app.route("/me")
    @login_required
    def me():
        uid = session["uid"]
        loans = q("""SELECT lo.*, b.title, b.author, b.year, l.name AS location
                     FROM loans lo JOIN books b ON b.id=lo.book_id
                     JOIN locations l ON l.id=lo.location_id
                     WHERE lo.member_id=? AND lo.returned_at IS NULL
                     ORDER BY lo.due""", (uid,))
        queue = [dict(r, position=queue_position(r["book_id"], r["location_id"], r["id"])) for r in
                 q("""SELECT r.*, b.title, b.author, l.name AS location
                     FROM reservations r JOIN books b ON b.id=r.book_id
                     JOIN locations l ON l.id=r.location_id
                     WHERE r.member_id=? AND r.status='queued'
                     ORDER BY r.joined_at""", (uid,))]
        history = q("""SELECT lo.book_id, b.title, b.author, lo.since, lo.returned_at
                       FROM loans lo JOIN books b ON b.id=lo.book_id
                       WHERE lo.member_id=? AND lo.returned_at IS NOT NULL
                       ORDER BY lo.returned_at DESC LIMIT 8""", (uid,))
        return render_template("me.html", loans=loans, queue=queue, history=history,
                               today=today().isoformat())

    @app.route("/loan/<int:loan_id>/renew", methods=["POST"])
    @login_required
    def renew(loan_id):
        ok, msg = renew_loan(loan_id, session["uid"])
        flash(msg, "ok" if ok else "err")
        return redirect(url_for("me"))

    @app.route("/loan/<int:loan_id>/return", methods=["POST"])
    @login_required
    def return_book(loan_id):
        ok, msg = return_loan(loan_id, session["uid"])
        flash(msg, "ok" if ok else "err")
        return redirect(url_for("me"))

    @app.route("/reservation/<int:res_id>/cancel", methods=["POST"])
    @login_required
    def cancel_reservation(res_id):
        db = get_db()
        cur = db.execute("UPDATE reservations SET status='cancelled' WHERE id=? AND member_id=? AND status='queued'",
                         (res_id, session["uid"]))
        db.commit()
        flash("Reservation withdrawn." if cur.rowcount else "That reservation no longer stands.",
              "ok" if cur.rowcount else "err")
        return redirect(url_for("me"))

    @app.route("/join", methods=["GET", "POST"])
    def join():
        if request.method == "POST":
            name = request.form.get("name", "").strip()
            email = request.form.get("email", "").strip().lower()
            pw = request.form.get("password", "")
            if len(name) < 2:
                err = "Please give your full name."
            elif not EMAIL_RE.fullmatch(email):
                err = "That email address does not look right."
            elif len(pw) < 8:
                err = "Passwords need at least 8 characters."
            else:
                try:
                    db = get_db()
                    cur = db.execute("INSERT INTO members (email, name, password_hash, joined_at) VALUES (?,?,?,?)",
                                     (email, name, generate_password_hash(pw), now().isoformat(timespec="seconds")))
                    db.commit()
                except sqlite3.IntegrityError:
                    err = "That email is already registered."
                else:
                    session["uid"] = cur.lastrowid
                    return redirect(url_for("me"))
            flash(err, "err")
        return render_template("join.html")

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if request.method == "POST":
            email = request.form.get("email", "").strip().lower()
            row = q("SELECT * FROM members WHERE email=?", (email,), one=True)
            if row and check_password_hash(row["password_hash"], request.form.get("password", "")):
                session["uid"] = row["id"]
                return redirect(request.args.get("next") or url_for("me"))
            flash("We could not match that email and password.", "err")
        return render_template("login.html")

    @app.route("/logout", methods=["POST"])
    def logout():
        session.pop("uid", None)
        return redirect(url_for("home"))

    return app


def nice_date(value):
    if not value:
        return ""
    d = dt.date.fromisoformat(str(value)[:10])
    return f"{d.day} {d:%B %Y}"


if __name__ == "__main__":
    if not os.path.exists(create_app().config["DB_PATH"]):
        raise SystemExit("No library database yet.  Run:  python seed.py")
    create_app().run(debug=True)
