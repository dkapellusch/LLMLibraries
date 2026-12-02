import secrets
from datetime import datetime
from pathlib import Path

from flask import Flask, abort, render_template, request, session

from . import db


def create_app(db_path=None, secret_key=None):
    app = Flask(__name__)
    app.config["DB_PATH"] = str(
        db_path
        or Path(__file__).parent.parent / "library.db"
    )
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
    )
    if secret_key:
        app.config["SECRET_KEY"] = secret_key
    else:
        key_file = Path(app.config["DB_PATH"]).with_suffix(".secret")
        if key_file.exists():
            app.config["SECRET_KEY"] = key_file.read_text()
        else:
            key = secrets.token_hex(32)
            key_file.write_text(key)
            app.config["SECRET_KEY"] = key

    db_path_file = Path(app.config["DB_PATH"])
    if not db_path_file.exists():
        with app.app_context():
            db.init_db()

    from . import auth, catalog

    app.register_blueprint(auth.bp)
    app.register_blueprint(catalog.bp)

    app.teardown_appcontext(db.close_db)

    @app.context_processor
    def inject():
        return {
            "current_user": auth.current_user(),
            "csrf_token": _csrf_token(),
            "locations": db.query("SELECT id, name FROM locations ORDER BY id"),
            "today": datetime.now().date().isoformat(),
        }

    @app.errorhandler(Exception)
    def error_page(e):
        code = getattr(e, "code", 500)
        if code == 404:
            message = "Nothing on this shelf."
        elif code == 400:
            message = "That form arrived without its token."
        else:
            message = "The library is momentarily unable to oblige."
        return render_template("error.html", code=code, message=message), code

    @app.before_request
    def verify_csrf():
        expected = session.get("csrf")
        if request.method == "POST" and (not expected or request.form.get("_csrf") != expected):
            abort(400, "Invalid form token.")

    return app


def _csrf_token():
    if "csrf" not in session:
        session["csrf"] = secrets.token_hex(16)
    return session["csrf"]
