"""The Shelf — a private lending library for rare books."""

import os
from pathlib import Path

from flask import Flask, abort, g, request, session

from . import views
from .db import init_db

ROOT = Path(__file__).resolve().parent.parent

DEFAULT_DB = ROOT / "library.db"
DEV_SECRET = "the-shelf-dev-key-do-not-use-in-production"


def create_app(database=None):
    app = Flask(
        __name__,
        template_folder=ROOT / "templates",
        static_folder=ROOT / "static",
    )
    app.config["DATABASE"] = str(database or os.environ.get("LIBRARY_DB") or DEFAULT_DB)
    app.config["SECRET_KEY"] = os.environ.get("LIBRARY_SECRET", DEV_SECRET)
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

    init_db(app.config["DATABASE"])
    app.register_blueprint(views.bp)
    app.errorhandler(404)(views.page_not_found)
    app.errorhandler(400)(views.bad_request)
    app.jinja_env.filters["datefmt"] = views.fmt_date

    @app.context_processor
    def inject_common():
        return {"member": views.current_member(), "csrf_token": views.csrf_token}

    @app.before_request
    def verify_csrf():
        token = session.get("_csrf")
        if request.method == "POST" and (not token or request.form.get("csrf") != token):
            abort(400)

    @app.teardown_appcontext
    def close_db(_exc):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    return app