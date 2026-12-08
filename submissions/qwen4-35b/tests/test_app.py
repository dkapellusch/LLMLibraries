"""End-to-end tests: every rule is exercised through the HTTP layer."""

from datetime import date, timedelta

from conftest import PASSWORD, post, sign_in


# ------------------------------------------------------------------ browsing

def test_home_renders_collection_stats(client, db):
    res = client.get("/")
    assert res.status_code == 200
    assert b"Rare books" in res.data
    assert b"lends 9 volumes" in res.data


def test_catalog_search_by_title(client, db):
    res = client.get("/catalog?q=Herbarium")
    assert b"The Curious Herbarium" in res.data
    assert b"Moths of the Baltic" not in res.data


def test_catalog_search_by_author(client, db):
    res = client.get("/catalog?q=Quill")
    assert b"Moths of the Baltic" in res.data
    assert b"The Curious Herbarium" not in res.data


def test_catalog_subject_filter(client, db):
    res = client.get("/catalog", query_string={"subject": "Entomology"})
    assert b"Moths of the Baltic" in res.data
    assert b"Herbarium" not in res.data


def test_catalog_shelf_filter_excludes_loaned_titles(client, app, db):
    borrower = app.test_client()
    sign_in(borrower)
    post(borrower, "/book/2/borrow")
    res = client.get("/catalog", query_string={"shelf": "1"})
    assert b"Moths of the Baltic" not in res.data
    assert b"The Curious Herbarium" in res.data


def test_catalog_page_argument_is_clamped(client, db):
    res = client.get("/catalog?page=999")
    assert b"Page 1 of 1" in res.data


def test_book_detail_lists_holdings(client, db):
    res = client.get("/book/1")
    assert res.status_code == 200
    assert b"Test Room" in res.data
    assert b"Second Room" in res.data
    assert b"BOT-1V" in res.data


def test_missing_book_is_404(client, db):
    assert client.get("/book/999").status_code == 404

def test_catalog_page_argument_is_clamped(client, db):
    res = client.get("/catalog?page=999")   # clamps to the last real page
    assert res.status_code == 200
    assert b"The Curious Herbarium" in res.data


def test_locations_pages(client, db):
    res = client.get("/locations")
    assert b"Test Room" in res.data and b"Second Room" in res.data
    res = client.get("/location/1")
    assert b"The Curious Herbarium" in res.data
    assert b"BOT-1V" in res.data
    assert client.get("/location/99").status_code == 404


# ---------------------------------------------------------------------- auth

def test_register_logs_you_in(client, db):
    res = post(client, "/register", name="Ada Lovelace", email="ada@example.com",
               password="analytical", confirm="analytical")
    assert res.status_code == 302
    assert res.headers["Location"].endswith("/account")
    page = client.get("/account")
    assert b"Ada Lovelace" in res.data or b"Ada Lovelace" in page.data
    assert b"THS-1004" in page.data


def test_register_rejects_short_password(client, db):
    res = post(client, "/register", name="Ada", email="ada@example.com",
               password="short", confirm="short", follow_redirects=True)
    assert b"at least 8 characters" in res.data
    with client.session_transaction() as sess:
        assert "member_id" not in sess


def test_register_rejects_duplicate_email(client, db):
    res = post(client, "/register", name="Impostor", email="eleanor@example.com",
               password="analytical", confirm="analytical", follow_redirects=True)
    assert b"already exists" in res.data


def test_login_rejects_bad_password(client, db):
    res = post(client, "/login", email="eleanor@example.com", password="wrong",
               follow_redirects=True)
    assert b"not recognised" in res.data


def test_post_without_csrf_token_is_rejected(client, db):
    res = client.post("/login", data={"email": "eleanor@example.com",
                                      "password": PASSWORD})
    assert res.status_code == 400


def test_account_requires_login(client, db):
    res = client.get("/account")
    assert res.status_code == 302
    assert "/login" in res.headers["Location"]


# ------------------------------------------------------------------- loans

def test_borrow_sets_due_date_three_weeks_out(client, db):
    sign_in(client)
    res = post(client, "/book/1/borrow", follow_redirects=True)
    assert b"Borrowed" in res.data
    loan = db.execute("SELECT * FROM loans WHERE member_id = 1").fetchone()
    assert loan is not None
    assert date.fromisoformat(loan["due_on"]) == date.today() + timedelta(days=21)
    assert b"On loan to you" in client.get("/book/1").data


def test_cannot_borrow_two_copies_of_one_title(client, db):
    sign_in(client)
    post(client, "/book/1/borrow")
    res = post(client, "/book/1/borrow", follow_redirects=True)
    assert b"already have" in res.data


def test_lending_limit_is_five_titles(client, db):
    sign_in(client)
    for book_id in range(1, 6):
        assert post(client, f"/book/{book_id}/borrow").status_code == 302
    res = post(client, "/book/6/borrow", follow_redirects=True)
    assert b"lending limit is 5" in res.data


def test_renew_extends_due_by_fourteen_days(client, db):
    sign_in(client)
    post(client, "/book/1/borrow")
    loan_id = db.execute("SELECT id FROM loans").fetchone()["id"]
    before = db.execute("SELECT due_on FROM loans WHERE id = ?",
                        (loan_id,)).fetchone()["due_on"]
    res = post(client, f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"Renewed" in res.data
    row = db.execute("SELECT due_on, renewals FROM loans WHERE id = ?",
                     (loan_id,)).fetchone()
    assert date.fromisoformat(row["due_on"]) == date.fromisoformat(before) + timedelta(days=14)
    assert row["renewals"] == 1


def test_renew_blocked_while_others_wait(client, db):
    sign_in(client, "eleanor@example.com")
    post(client, "/book/1/borrow")
    loan_id = db.execute("SELECT id FROM loans").fetchone()["id"]
    sign_in(client, "harriet@example.com")
    post(client, "/book/1/reserve")  # holds the second copy
    sign_in(client, "eleanor@example.com")
    res = post(client, f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"waiting for this title" in res.data


def test_renew_limit_is_two(client, db):
    sign_in(client)
    post(client, "/book/1/borrow")
    loan_id = db.execute("SELECT id FROM loans").fetchone()["id"]
    post(client, f"/loan/{loan_id}/renew")
    post(client, f"/loan/{loan_id}/renew")
    res = post(client, f"/loan/{loan_id}/renew", follow_redirects=True)
    assert b"maximum of renewals" in res.data


def test_return_frees_the_copy(client, db):
    sign_in(client)
    post(client, "/book/1/borrow")
    loan_id = db.execute("SELECT id FROM loans").fetchone()["id"]
    post(client, f"/loan/{loan_id}/return")
    assert db.execute("SELECT returned_on FROM loans WHERE id = ?",
                      (loan_id,)).fetchone()["returned_on"] is not None


# ----------------------------------------------------------- reservations

def test_reserve_holds_a_free_copy(client, db):
    sign_in(client)
    res = post(client, "/book/3/reserve", follow_redirects=True)
    assert b"held for you" in res.data
    row = db.execute("SELECT state, copy_id FROM reservations").fetchone()
    assert row["state"] == "ready" and row["copy_id"] == 4


def test_pickup_turns_a_hold_into_a_loan(client, db):
    sign_in(client)
    post(client, "/book/3/reserve")
    res_id = db.execute("SELECT id FROM reservations").fetchone()["id"]
    res = post(client, f"/reservation/{res_id}/pickup", follow_redirects=True)
    assert b"Collected" in res.data
    loan = db.execute("SELECT * FROM loans WHERE member_id = 1").fetchone()
    assert loan["copy_id"] == 4
    assert db.execute("SELECT COUNT(*) FROM reservations").fetchone()[0] == 0


def test_queue_promotes_on_return(client, db):
    sign_in(client, "eleanor@example.com")
    post(client, "/book/2/borrow")  # book 2 has a single copy
    loan_id = db.execute("SELECT id FROM loans").fetchone()["id"]

    sign_in(client, "harriet@example.com")
    post(client, "/book/2/reserve")
    row = db.execute("SELECT state FROM reservations WHERE member_id = 2").fetchone()
    assert row["state"] == "queued"
    assert b"position 1" in client.get("/book/2").data

    sign_in(client, "eleanor@example.com")
    post(client, f"/loan/{loan_id}/return")
    row = db.execute("SELECT state, copy_id FROM reservations"
                     " WHERE member_id = 2").fetchone()
    assert row["state"] == "ready" and row["copy_id"] == 3


def test_cancelling_a_hold_promotes_the_queue(client, db):
    sign_in(client, "eleanor@example.com")
    post(client, "/book/1/borrow")           # copy 1 out
    sign_in(client, "harriet@example.com")
    post(client, "/book/1/reserve")          # copy 2 held
    sign_in(client, "rupert@example.com")
    post(client, "/book/1/reserve")          # queued

    hold_id = db.execute("SELECT id FROM reservations WHERE member_id = 2").fetchone()["id"]
    sign_in(client, "harriet@example.com")
    post(client, f"/reservation/{hold_id}/cancel")
    row = db.execute("SELECT state, copy_id FROM reservations"
                     " WHERE member_id = 3").fetchone()
    assert row["state"] == "ready" and row["copy_id"] == 2


def test_account_shows_loans_holds_and_queue(client, app, db):
    eleanor = app.test_client()
    sign_in(eleanor)
    post(eleanor, "/book/2/borrow")          # single copy out

    harriet = app.test_client()
    sign_in(harriet, "harriet@example.com")
    post(harriet, "/book/3/reserve")         # held

    rupert = app.test_client()
    sign_in(rupert, "rupert@example.com")
    post(rupert, "/book/2/reserve")          # queued

    assert b"Moths of the Baltic" in eleanor.get("/account").data
    assert b"Meditations on Electricity" in harriet.get("/account").data
    queue_page = rupert.get("/account").data
    assert b"In the queue" in queue_page
    assert b"position 1" in queue_page


# ------------------------------------------------------------------ reviews

def test_review_flow(client, db):
    sign_in(client)
    res = post(client, "/book/1/review", rating="5", text="Handsome copy.",
               follow_redirects=True)
    assert b"Handsome copy." in res.data

    again = post(client, "/book/1/review", rating="4", text="Second try.",
                 follow_redirects=True)
    assert b"already reviewed" in again.data

    page = client.get("/book/1").data
    assert b"5.0" in page          # average rating shown
    assert b"1 review" in page


def test_review_requires_rating_and_text(client, db):
    sign_in(client)
    res = post(client, "/book/1/review", rating="", text="", follow_redirects=True)
    assert b"A rating and a few words" in res.data
    assert db.execute("SELECT COUNT(*) FROM reviews").fetchone()[0] == 0