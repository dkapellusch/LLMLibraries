import re
import sqlite3

import pytest

from athenaeum import create_app
from athenaeum.db import SCHEMA


# -- domain-level: a bare sqlite connection, as circ.py uses it ---------------

@pytest.fixture()
def db(tmp_path):
    conn = sqlite3.connect(tmp_path / "circ.db")
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA.read_text())
    conn.execute(
        "INSERT INTO locations (id, name, address, hours)"
        " VALUES (1, 'Bond Street Vault', '12 Bond Street', 'Tue-Sat, 10-6')"
    )
    conn.commit()
    yield conn


def add_member(conn, name):
    cur = conn.execute(
        "INSERT INTO members (name, email, pass_hash) VALUES (?, ?, 'x')",
        (name, f"{name.lower().replace(' ', '.')}@x.example"),
    )
    conn.commit()
    return cur.lastrowid


def add_book(conn, title="A Title", copies=1):
    cur = conn.execute(
        "INSERT INTO books (title, author, year, subject, rarity, location_id,"
        " shelfmark, description) VALUES (?, 'Author', 1600, 'Philosophy',"
        " 'rare', 1, 'B 1.a.1', '<p>Desc.</p>')",
        (title,),
    )
    book_id = cur.lastrowid
    for _ in range(copies):
        conn.execute("INSERT INTO copies (book_id, status) VALUES (?, 'available')",
                     (book_id,))
    conn.commit()
    return book_id


# -- HTTP-level ----------------------------------------------------------------

@pytest.fixture()
def app(tmp_path):
    app = create_app(db_path=tmp_path / "app.db", secret_key="test")
    with app.app_context():
        from athenaeum.db import get_db
        get_db().execute(
            "INSERT INTO locations (id, name, address, hours)"
            " VALUES (1, 'Bond Street Vault', '12 Bond Street', 'Tue-Sat, 10-6')"
        )
        get_db().commit()
    yield app


@pytest.fixture()
def client(app):
    return app.test_client()


def csrf_token(client, path="/register"):
    html = client.get(path).data.decode()
    return re.search(r'name="_csrf" value="([^"]+)"', html).group(1)


def register(client, name, email, password="password1"):
    token = csrf_token(client)
    return client.post(
        "/register",
        data={"name": name, "email": email, "password": password, "_csrf": token},
        follow_redirects=True,
    )
