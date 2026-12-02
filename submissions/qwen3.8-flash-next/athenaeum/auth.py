from functools import wraps

from flask import (
    Blueprint,
    flash,
    g,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash

from .db import get_db

bp = Blueprint("auth", __name__)


def current_user():
    if "user" not in g:
        g.user = None
        if uid := session.get("uid"):
            g.user = get_db().execute(
                "SELECT id, name, email, role, joined FROM members WHERE id = ?",
                (uid,),
            ).fetchone()
    return g.user


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if current_user() is None:
            return redirect(url_for("auth.login", next=request.path))
        return view(*args, **kwargs)

    return wrapped


@bp.route("/register", methods=("GET", "POST"))
def register():
    if request.method == "POST":
        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip()
        password = request.form.get("password", "")
        errors = []
        if not name or len(name) > 60:
            errors.append("Please give your name.")
        if not email or "@" not in email or len(email) > 120:
            errors.append("A valid email address is required.")
        if len(password) < 8:
            errors.append("Passwords must be at least 8 characters.")
        db = get_db()
        if not errors and db.execute(
            "SELECT 1 FROM members WHERE email = ?", (email,)
        ).fetchone():
            errors.append("That email is already enrolled.")
        if errors:
            for e in errors:
                flash(e)
        else:
            cur = db.execute(
                "INSERT INTO members (name, email, pass_hash) VALUES (?, ?, ?)",
                (name, email, generate_password_hash(password)),
            )
            db.commit()
            session["uid"] = cur.lastrowid
            flash("Welcome to the Athenaeum.")
            return redirect(url_for("catalog.index"))
    return render_template("register.html")


@bp.route("/login", methods=("GET", "POST"))
def login():
    if request.method == "POST":
        email = request.form.get("email", "").strip()
        password = request.form.get("password", "")
        user = get_db().execute(
            "SELECT * FROM members WHERE email = ?", (email,)
        ).fetchone()
        if user and check_password_hash(user["pass_hash"], password):
            session["uid"] = user["id"]
            next_url = request.args.get("next", "")
            if not (next_url.startswith("/") and not next_url.startswith("//")):
                next_url = url_for("catalog.index")
            return redirect(next_url)
        flash("No member with that email and password.")
    return render_template("login.html")


@bp.post("/logout")
def logout():
    session.pop("uid", None)
    flash("Signed out.")
    return redirect(url_for("catalog.index"))
