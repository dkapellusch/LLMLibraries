"""Shared fixtures: a small deterministic library to test against.

The fixture database holds 3 rooms-worth of featured titles plus six
extra single-copy volumes for the lending-limit tests. All members
share the password PASSWORD.
"""

from datetime import date

import pytest
from werkzeug.security import generate_password_hash

from library import create_app
from library.db import connect

PASSWORD = "open-stack"

FEATURED = [
    ("The Curious Herbarium", "Edmund Vance", 1780, "Botany & Gardening", "Scarce"),
    ("Notes on the Moths of the Baltic", "Harriet Quill", 1822, "Entomology", "Rare"),
    ("Meditations on Electricity", "Silas Thorn", 1795, "Natural Philosophy", "Unique"),
]


@pytest.fixture
def app(tmp_path):
    app = create_app(database=tmp_path / "test.db")
    app.config["TESTING"] = True
    return app


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def db(app):
    conn = connect(app.config["DATABASE"])
    _seed_fixture(conn)
    yield conn
    conn.close()


def _seed_fixture(conn):
    with conn:
        conn.execute(
            "INSERT INTO locations (id, name, address, opened, hours)"
            " VALUES (1, 'Test Room', '1 Test Lane', 1900, 'Daily')")
        conn.execute(
            "INSERT INTO locations (id, name, address, opened, hours)"
            " VALUES (2, 'Second Room', '2 Test Lane', 1900, 'Daily')")

        pw = generate_password_hash(PASSWORD)
        for mid, name, email in [
            (1, "Eleanor Vance", "eleanor@example.com"),
            (2, "Harriet Quill", "harriet@example.com"),
            (3, "Rupert Vane", "rupert@example.com"),
        ]:
            conn.execute(
                "INSERT INTO members (id, name, email, password_hash, card_no, joined)"
                " VALUES (?,?,?,?,?,?)",
                (mid, name, email, pw, f"THS-{1000 + mid}", date.today().isoformat()))

        titles = list(FEATURED)
        for i in range(6):
            titles.append((f"Additional Volume {i + 1}", "Anonymous", 1800 + i,
                           "History & Antiquities", "Common"))
        for title, author, year, subject, rarity in titles:
            conn.execute(
                "INSERT INTO books (title, author, year, subject, imprint, rarity,"
                " pages, acquired, description) VALUES (?,?,?,?,?,?,?,?,?)",
                (title, author, year, subject,
                 "Printed for E. Hawthorne, London", rarity, 240,
                 date.today().isoformat(), "A fixture volume."))

        # Book 1: two copies (one per room). Book 2: one copy (room 1).
        # Book 3: one copy (room 2). Books 4-9: one copy each (room 1).
        copies = [(1, 1, 1, "BOT-1V"), (2, 1, 2, "BOT-1V"),
                  (3, 2, 1, "ENT-2Q"), (4, 3, 2, "PHY-3T")]
        copies += [(cid, cid - 1, 1, f"HIS-{cid}X") for cid in range(5, 11)]
        for copy_id, book_id, loc, shelf in copies:
            conn.execute(
                "INSERT INTO copies (id, book_id, location_id, shelf)"
                " VALUES (?,?,?,?)",
                (copy_id, book_id, loc, shelf))


# ------------------------------------------------------------------- helpers

def csrf(client):
    with client.session_transaction() as sess:
        return sess.setdefault("_csrf", "test-token")


def post(client, url, follow_redirects=False, **fields):
    fields["csrf"] = csrf(client)
    return client.post(url, data=fields, follow_redirects=follow_redirects)


def sign_in(client, email="eleanor@example.com"):
    return post(client, "/login", email=email, password=PASSWORD)