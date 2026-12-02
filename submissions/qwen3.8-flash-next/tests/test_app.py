import datetime as dt

import pytest

from app import SCHEMA, create_app, generate_password_hash, get_db


@pytest.fixture()
def app(tmp_path):
    app = create_app(db_path=str(tmp_path / "test.db"), secret="test")
    with app.app_context():
        db = get_db()
        db.executescript(SCHEMA)
        db.executemany("INSERT INTO locations (id, name, address, hours) VALUES (?,?,?,?)",
                       [(1, "Long Room", "addr 1", "9-5"), (2, "Cellar", "addr 2", "1-6")])
        for i, name in enumerate(["Ann Adder", "Ben Boxer", "Cy Cat", "De Doe", "Ed Ewe", "Fi Fox"]):
            db.execute("INSERT INTO members (id, email, name, password_hash, joined_at) VALUES (?,?,?,?,?)",
                       (i + 1, f"{name.split()[0].lower()}@x.example", name,
                        generate_password_hash("password"), "2024-01-01T00:00:00"))
        db.commit()
    return app


@pytest.fixture()
def client(app):
    return app.test_client()


def add_book(db, title, author="A. Uthor", year=1650, subject="History"):
    return db.execute("INSERT INTO books (title, author, year, subject, description) VALUES (?,?,?,?,?)",
                      (title, author, year, subject, "desc")).lastrowid


def add_copy(db, book_id, location_id):
    return db.execute("INSERT INTO copies (book_id, location_id, barcode) VALUES (?,?,?)",
                      (book_id, location_id, f"C-{book_id}-{location_id}-{db.execute('SELECT COUNT(*) FROM copies').fetchone()[0]}")).lastrowid


def db_insert_loan(db, copy_id, book_id, member_id, location_id, due, renewals=0):
    db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due, renewals) VALUES (?,?,?,?,?,?,?)",
               (copy_id, book_id, member_id, location_id, "2026-01-01", due, renewals))
    db.execute("UPDATE copies SET state='on_loan' WHERE id=?", (copy_id,))
    return db.execute("SELECT last_insert_rowid()").fetchone()[0]


def login(client, email="ann@x.example"):
    return client.post("/login", data={"email": email, "password": "password"},
                       follow_redirects=True)


def uid(app, email):
    with app.app_context():
        return get_db().execute("SELECT id FROM members WHERE email=?", (email,)).fetchone()["id"]


# ---------------------------------------------------------------- auth

def test_register_sign_in_out(client):
    r = client.post("/join", data={"name": "Zoe New", "email": "zoe@x.example",
                                   "password": "longenough"}, follow_redirects=True)
    assert r.status_code == 200 and b"My library" in r.data
    r = client.post("/logout", follow_redirects=True)
    assert r.status_code == 200
    client.post("/login", data={"email": "zoe@x.example", "password": "wrong"}, follow_redirects=True)
    r = client.post("/login", data={"email": "zoe@x.example", "password": "longenough"},
                    follow_redirects=True)
    assert b"My library" in r.data


def test_register_rejects_bad_input(client):
    r = client.post("/join", data={"name": "X", "email": "nope", "password": "short"},
                    follow_redirects=True)
    assert r.status_code == 200
    r = client.post("/join", data={"name": "Fine Name", "email": "ann@x.example",
                                   "password": "longenough"}, follow_redirects=True)
    assert b"already registered" in r.data


def test_me_requires_login(client):
    r = client.get("/me")
    assert r.status_code == 302 and "/login" in r.headers["Location"]


# ------------------------------------------------------------- catalog

def test_catalog_search_subject_and_pages(client, app):
    with app.app_context():
        db = get_db()
        for i in range(30):
            add_book(db, f"Maritime Ledger {i}", subject="Cartography & Travel")
        add_book(db, "Comets Over Cairo", author="W. comet", subject="Divinity")
        db.commit()
    r = client.get("/catalog?q=Comets").data.decode()
    assert "Comets Over Cairo" in r and "Maritime Ledger 1" not in r
    assert "Comets Over Cairo" in client.get("/catalog?q=w. comet").data.decode()
    body = client.get("/catalog?subject=Cartography%20%26%20Travel").data.decode()
    assert "Maritime Ledger 29" in body and "Comets" not in body
    body = client.get("/catalog?page=2").data.decode()
    assert "of 2" in body


# ---------------------------------------------------------- lending

def test_reserve_available_copy_is_an_instant_loan(client, app):
    with app.app_context():
        book_id = add_book(get_db(), "Available Works", subject="History")
        add_copy(get_db(), book_id, 1)
        get_db().commit()
    login(client)
    r = client.post(f"/book/{book_id}/reserve", data={"location_id": 1}, follow_redirects=True)
    assert b"Collected from Long Room" in r.data
    with app.app_context():
        loan = get_db().execute("SELECT * FROM loans").fetchone()
        assert loan["member_id"] == uid(app, "ann@x.example")
        assert get_db().execute("SELECT state FROM copies").fetchone()[0] == "on_loan"
        assert get_db().execute("SELECT COUNT(*) FROM reservations").fetchone()[0] == 0


def test_reserve_when_all_out_joins_queue_in_order(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "All Out Atlas", subject="Cartography & Travel")
        copy = add_copy(db, book_id, 1)
        db_insert_loan(db, copy, book_id, 6, 1, "2026-06-01")
        db.commit()
    login(client, "ann@x.example")
    r = client.post(f"/book/{book_id}/reserve", data={"location_id": 1}, follow_redirects=True)
    assert b"queue at Long Room" in r.data and b"position 1" in r.data
    login(client, "ben@x.example")
    r = client.post(f"/book/{book_id}/reserve", data={"location_id": 1}, follow_redirects=True)
    assert b"position 2" in r.data
    with app.app_context():
        assert get_db().execute(
            "SELECT COUNT(*) FROM reservations WHERE status='queued'").fetchone()[0] == 2


def test_queue_position_advances_after_handoff(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Queue Order")
        copy = add_copy(db, book_id, 1)
        loan_id = db_insert_loan(db, copy, book_id, 1, 1, "2099-01-01")
        db.commit()
    login(client, "ben@x.example")
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1})
    login(client, "cy@x.example")
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1})
    r = client.get(f"/book/{book_id}").data.decode()
    assert "position 2" in r.lower()
    login(client, "ann@x.example")
    client.post(f"/loan/{loan_id}/return", follow_redirects=True)
    login(client, "cy@x.example")
    r = client.get(f"/book/{book_id}").data.decode()
    assert "position 1" in r.lower()


def test_reserve_twice_at_same_location_is_rejected(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Queue Twice")
        copy = add_copy(db, book_id, 1)
        db_insert_loan(db, copy, book_id, 6, 1, "2026-06-01")
        db.commit()
    login(client)
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1}, follow_redirects=True)
    r = client.post(f"/book/{book_id}/reserve", data={"location_id": 1}, follow_redirects=True)
    assert b"already in the queue" in r.data


def test_return_hands_copy_to_next_in_queue(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Hand Me Down")
        copy = add_copy(db, book_id, 1)
        loan_id = db_insert_loan(db, copy, book_id, 1, 1, "2099-01-01")
        db.commit()
    login(client, "ben@x.example")
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1})  # ben queued behind ann
    login(client, "cy@x.example")
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1})  # cy queued second
    login(client, "ann@x.example")
    r = client.post(f"/loan/{loan_id}/return", follow_redirects=True)
    assert b"held for" in r.data
    with app.app_context():
        db = get_db()
        loans = db.execute("SELECT * FROM loans WHERE returned_at IS NULL ORDER BY id").fetchall()
        assert [l["member_id"] for l in loans] == [2]  # ben now holds the copy
        assert db.execute("SELECT state FROM copies").fetchone()[0] == "on_loan"
        assert db.execute("SELECT COUNT(*) FROM reservations WHERE status='queued'").fetchone()[0] == 1


def test_return_with_empty_queue_shelves_copy(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Quiet Title")
        copy = add_copy(db, book_id, 2)
        loan_id = db_insert_loan(db, copy, book_id, 1, 2, "2099-01-01")
        db.commit()
    login(client)
    r = client.post(f"/loan/{loan_id}/return", follow_redirects=True)
    assert b"Returned. Thank you." in r.data
    with app.app_context():
        assert get_db().execute("SELECT state FROM copies").fetchone()[0] == "available"


def test_renew_extends_and_respects_limits(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Renewal Study")
        copy = add_copy(db, book_id, 1)
        first_due = (dt.date.today() + dt.timedelta(days=7)).isoformat()
        loan_id = db_insert_loan(db, copy, book_id, 1, 1, first_due, renewals=0)
        db.commit()
    login(client)
    r = client.post(f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"Renewed" in r.data
    with app.app_context():
        loan = get_db().execute("SELECT * FROM loans").fetchone()
        assert loan["due"] > first_due and loan["renewals"] == 1
    # second renewal ok, third blocked
    r = client.post(f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"Renewed" in r.data
    r = client.post(f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"renewal limit" in r.data


def test_renew_blocked_when_someone_waits(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Waiting Blocks Renewal")
        copy = add_copy(db, book_id, 1)
        due = (dt.date.today() + dt.timedelta(days=7)).isoformat()
        loan_id = db_insert_loan(db, copy, book_id, 1, 1, due)
        db.execute("INSERT INTO reservations (book_id, member_id, location_id, joined_at) VALUES (?,?,?,?)",
                   (book_id, 2, 1, "2026-01-01T00:00:00"))
        db.commit()
    login(client)
    r = client.post(f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"waiting for this title" in r.data


def test_member_loan_cap(client, app):
    with app.app_context():
        db = get_db()
        for i in range(4):
            b = add_book(db, f"Cap Volume {i}")
            c = add_copy(db, b, 1)
            db_insert_loan(db, c, b, 1, 1, "2099-01-01")
        fresh = add_book(db, "Cap Exempt")
        add_copy(db, fresh, 2)
        db.commit()
    login(client)
    r = client.post(f"/book/{fresh}/reserve", data={"location_id": 2}, follow_redirects=True)
    assert b"at most 4" in r.data


# ------------------------------------------------------------- reviews

def test_review_created_once_with_valid_rating(client, app):
    with app.app_context():
        book_id = add_book(get_db(), "Reviewed Work")
        get_db().commit()
    login(client)
    r = client.post(f"/book/{book_id}/review", data={"rating": "5", "body": "Superb plates."},
                    follow_redirects=True)
    assert b"Superb plates." in r.data
    r = client.post(f"/book/{book_id}/review", data={"rating": "4", "body": "again"},
                    follow_redirects=True)
    assert b"already reviewed" in r.data
    login(client, "ben@x.example")
    r = client.post(f"/book/{book_id}/review", data={"rating": "9", "body": "oops"},
                    follow_redirects=True)
    assert b"rating between 1 and 5" in r.data


def test_cancel_reservation(client, app):
    with app.app_context():
        db = get_db()
        book_id = add_book(db, "Withdrawal Slip")
        copy = add_copy(db, book_id, 1)
        db_insert_loan(db, copy, book_id, 6, 1, "2026-06-01")
        db.commit()
    login(client)
    client.post(f"/book/{book_id}/reserve", data={"location_id": 1})
    with app.app_context():
        res_id = get_db().execute("SELECT id FROM reservations").fetchone()[0]
    r = client.post(f"/reservation/{res_id}/cancel", follow_redirects=True)
    assert b"withdrawn" in r.data
    with app.app_context():
        assert get_db().execute("SELECT status FROM reservations").fetchone()[0] == "cancelled"


def test_unknown_book_404(client):
    assert client.get("/book/424242").status_code == 404
