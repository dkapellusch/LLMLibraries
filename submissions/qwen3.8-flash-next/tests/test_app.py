from conftest import csrf_token, register


def flask_book(app, title, copies=1, subject="Philosophy", available=True):
    with app.app_context():
        from athenaeum.db import get_db

        cur = get_db().execute(
            "INSERT INTO books (title, author, year, subject, rarity, location_id,"
            " shelfmark, description) VALUES (?,?,?,?,?,?,?,?)",
            (title, "An Author", 1600, subject, "rare", 1, "B 1.a.1",
             "<p>A description.</p>"),
        )
        book_id = cur.lastrowid
        for _ in range(copies):
            status = "available" if available else "checked_out"
            get_db().execute(
                "INSERT INTO copies (book_id, status) VALUES (?, ?)",
                (book_id, status),
            )
        get_db().commit()
    return book_id


def test_home_renders(client):
    body = client.get("/").data.decode()
    assert "Athenaeum" in body and "Rare books" in body


def test_account_requires_login(client):
    resp = client.get("/account")
    assert resp.status_code == 302
    assert "/login" in resp.headers["Location"]


def test_register_login_logout(client):
    body = register(client, "Rowland Bright", "row@x.example").data.decode()
    assert "Welcome to the Athenaeum" in body

    body = client.get("/account").data.decode()
    assert "Rowland Bright" in body and "Nothing out at the moment" in body

    token = csrf_token(client, "/account")
    logout = client.post("/logout", data={"_csrf": token}, follow_redirects=True)
    assert "Signed out" in logout.data.decode()
    assert client.get("/account").status_code == 302

    token = csrf_token(client)
    resp = client.post(
        "/login",
        data={"email": "row@x.example", "password": "password1", "_csrf": token},
        follow_redirects=True,
    )
    assert "Rowland" in resp.data.decode()  # name appears in masthead nav

    token = csrf_token(client)
    resp = client.post(
        "/login",
        data={"email": "row@x.example", "password": "wrong-password", "_csrf": token},
    )
    assert "No member with that email and password." in resp.data.decode()


def test_register_rejects_weak_or_duplicate(client):
    resp = register(client, "No Password", "no@x.example", password="short")
    assert "at least 8 characters" in resp.data.decode()
    register(client, "First Person", "dup@x.example")
    resp = register(client, "Second Person", "dup@x.example")
    assert "already enrolled" in resp.data.decode()


def test_post_without_csrf_token_rejected(client):
    resp = client.post("/login", data={"email": "x@x.example", "password": "whatever"})
    assert resp.status_code == 400


def test_catalog_search_and_filters(client, app):
    flask_book(app, "Comets of Thule", subject="Astronomy")
    flask_book(app, "Salt of Numidia", subject="Chemistry of Brine", available=False)
    flask_book(app, "The Salt Road", subject="Cartography")

    body = client.get("/catalog?q=comet").data.decode()
    assert "Comets of Thule" in body and "The Salt Road" not in body
    assert "1 title" in body

    body = client.get("/catalog?q=salt").data.decode()
    assert "Salt of Numidia" in body and "The Salt Road" in body

    body = client.get("/catalog?subject=Cartography").data.decode()
    assert "The Salt Road" in body and "Comets of Thule" not in body

    body = client.get("/catalog?avail=1").data.decode()
    assert "Comets of Thule" in body and "Salt of Numidia" not in body


def test_catalog_sort_and_pagination(client, app):
    titles = [f"Volume {i:02d}" for i in range(1, 31)]
    for t in titles:
        flask_book(app, t)
    body = client.get("/catalog?subject=Philosophy&sort=title&page=2").data.decode()
    assert "Volume 25" in body and "Volume 01" not in body
    assert "Page 2 of 2" in body
    # sorting keeps the active filter
    assert 'name="subject" value="Philosophy"' in body


def test_book_page_queue_actions(client, app):
    book_id = flask_book(app, "The Obscure Inheritance", available=False)
    register(client, "Waiter Person", "wait@x.example")

    body = client.get(f"/book/{book_id}").data.decode()
    assert "Join the queue" in body

    token = csrf_token(client, f"/book/{book_id}")
    resp = client.post(f"/book/{book_id}/hold", data={"_csrf": token},
                       follow_redirects=True)
    assert "#1 in the queue" in resp.data.decode()
    assert "#1" in client.get(f"/book/{book_id}").data.decode()

    token = csrf_token(client, f"/book/{book_id}")
    resp = client.post(f"/book/{book_id}/unhold", data={"_csrf": token},
                       follow_redirects=True)
    assert "Reservation released." in resp.data.decode()


def test_review_flow(client, app):
    book_id = flask_book(app, "Roads and Mirrors")
    register(client, "Reviewer Person", "rev@x.example")
    url = f"/book/{book_id}"

    token = csrf_token(client, url)
    resp = client.post(
        f"{url}/review",
        data={"_csrf": token, "rating": "4", "body": "Luminous throughout; read the plates first."},
        follow_redirects=True,
    )
    assert "Review recorded" in resp.data.decode()
    assert "Luminous throughout" in resp.data.decode()

    token = csrf_token(client, url)
    resp = client.post(
        f"{url}/review",
        data={"_csrf": token, "rating": "3", "body": "A second note, contradicting the first."},
        follow_redirects=True,
    )
    assert "already reviewed" in resp.data.decode()

    token = csrf_token(client, url)
    resp = client.post(
        f"{url}/review",
        data={"_csrf": token, "rating": "9", "body": "Rating beyond the scale entirely."},
        follow_redirects=True,
    )
    assert "Choose a rating" in resp.data.decode()


def test_loan_renew_and_return_via_account_page(client, app):
    book_id = flask_book(app, "Meridians of Cambria")
    register(client, "Lender Person", "lend@x.example")
    token = csrf_token(client, f"/book/{book_id}")
    client.post(f"/book/{book_id}/claim", data={"_csrf": token},
                follow_redirects=True)

    body = client.get("/account").data.decode()
    assert "Meridians of Cambria" in body
    loan_id = 1  # the first loan ever made in this test database

    token = csrf_token(client, "/account")
    resp = client.post(f"/loan/{loan_id}/renew", data={"_csrf": token},
                       follow_redirects=True)
    assert "Renewed." in resp.data.decode()

    token = csrf_token(client, "/account")
    resp = client.post(f"/loan/{loan_id}/return", data={"_csrf": token},
                       follow_redirects=True)
    assert "Returned, thank you." in resp.data.decode()
    assert "Nothing out at the moment" in client.get("/account").data.decode()


def test_return_then_requeue_marks_hold_ready(client, app):
    book_id = flask_book(app, "The Travelling Mazes", copies=1)
    register(client, "Holder Person", "hold@x.example")

    # borrow the copy, give it back, queue up again: the returned copy
    # is set aside at once, so the account must show it as Ready
    token = csrf_token(client, f"/book/{book_id}")
    client.post(f"/book/{book_id}/claim", data={"_csrf": token},
                follow_redirects=True)
    token = csrf_token(client, "/account")
    client.post("/loan/1/return", data={"_csrf": token}, follow_redirects=True)

    token = csrf_token(client, f"/book/{book_id}")
    resp = client.post(f"/book/{book_id}/hold", data={"_csrf": token},
                       follow_redirects=True)
    assert "#1 in the queue" in resp.data.decode()

    body = client.get("/account").data.decode()
    assert "Ready" in body

    token = csrf_token(client, f"/book/{book_id}")
    resp = client.post(f"/book/{book_id}/claim", data={"_csrf": token},
                       follow_redirects=True)
    assert "Taken out" in resp.data.decode()
    body = client.get(f"/book/{book_id}").data.decode()
    assert "Due back" in body


def test_404_for_unknown_book(client):
    resp = client.get("/book/999999")
    assert resp.status_code == 404
    assert "Nothing on this shelf." in resp.data.decode()
