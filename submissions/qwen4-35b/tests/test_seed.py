"""Seed tests: determinism, invariants, and the collection minimum."""

import sqlite3

import pytest

from library.seed import DEFAULT_BOOKS, main, seed


def _rows(path, query):
    db = sqlite3.connect(path)
    try:
        return db.execute(query).fetchall()
    finally:
        db.close()


def test_seed_is_deterministic(tmp_path):
    a, b = tmp_path / "a.db", tmp_path / "b.db"
    seed(a, 60)
    seed(b, 60)
    catalog = "SELECT title, author, year, subject, rarity FROM books ORDER BY id"
    assert _rows(a, catalog) == _rows(b, catalog)


def test_seed_small_counts(tmp_path):
    p = tmp_path / "small.db"
    counts = seed(p, 60)
    assert counts["books"] == 60
    assert counts["copies"] >= 60
    assert counts["members"] == 40
    assert _rows(p, "SELECT COUNT(*) FROM books")[0][0] == 60
    # every copy belongs to a known book and location
    assert _rows(p, """SELECT COUNT(*) FROM copies c
                       LEFT JOIN books b ON b.id = c.book_id
                       LEFT JOIN locations l ON l.id = c.location_id
                       WHERE b.id IS NULL OR l.id IS NULL""")[0][0] == 0


def test_seed_refuses_to_clobber(tmp_path):
    p = tmp_path / "c.db"
    seed(p, 10)
    with pytest.raises(SystemExit):
        main(["--db", str(p)])


def test_default_seed_meets_the_five_thousand_minimum(tmp_path):
    p = tmp_path / "full.db"
    counts = seed(p, DEFAULT_BOOKS)
    assert counts["books"] >= 5000
    assert counts["copies"] >= counts["books"]
    assert counts["members"] == 40
    assert counts["loans"] > 0
    assert counts["reservations"] > 0
    assert counts["reviews"] > 0
    # titles are unique within the catalogue
    assert _rows(p, "SELECT COUNT(DISTINCT title) FROM books")[0][0] == counts["books"]