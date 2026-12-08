"""Seed a full collection into the database.

    python -m library.seed [--books N] [--db PATH] [--reset]

Deterministic: the same book count always yields the same collection.
"""

import argparse
import random
import sys
from datetime import date, timedelta
from pathlib import Path

from werkzeug.security import generate_password_hash

from .db import connect, init_db

DEFAULT_DB = Path(__file__).resolve().parent.parent / "library.db"
DEMO_PASSWORD = "open-stack"
DEFAULT_BOOKS = 5200

# ------------------------------------------------------------------ word banks

LOCATIONS = [
    ("Ashcombe Priory", "14 Cloister Way, Ashcombe", 1861, "Tue–Sat, 10–6"),
    ("The Vellum House", "9 Quill Lane, Marbury", 1874, "Mon–Fri, 9–5"),
    ("Blackwood Reading Room", "116 Alder Street, Blackwood", 1898, "Wed–Sun, 11–7"),
    ("Fenwick Archive", "2 Tannery Row, Fenwick", 1912, "By appointment"),
    ("Meridian Depository", "Unit 4, Compass Yard, Meridian", 1954, "Mon–Thu, 10–4"),
    ("Saltmarsh Annexe", "1 Harbour Steps, Saltmarsh", 1987, "Fri–Sun, 12–6"),
]

FIRSTS = [
    "Eleanor", "Edmund", "Harriet", "Silas", "Beatrix", "Ambrose", "Cecily", "Gervase",
    "Rowena", "Peregrine", "Adelaide", "Thaddeus", "Millicent", "Horatio", "Cordelia",
    "Rupert", "Prudence", "Algernon", "Theodora", "Benedict", "Arabella", "Cosimo",
    "Honoria", "Lionel", "Clemency", "Faustus", "Octavia", "Percival", "Rosalind",
    "Wyatt", "Isolde", "Gideon", "Verity", "Anselm", "Marigold", "Leander", "Hester",
    "Bartholomew", "Fitzwilliam", "Guinevere", "Ignatius", "Juliana", "Kestrel",
    "Lucretia", "Miles", "Nero", "Ottoline", "Phineas", "Quintin", "Renfrew",
]

LASTS = [
    "Vance", "Hawthorne", "Blackwood", "Fairbrother", "Elliston", "Merriweather",
    "Quill", "Thorne", "Ashcombe", "Bleakman", "Cheesewright", "Downton", "Fenwick",
    "Goulding", "Harrowby", "Ironside", "Jynks", "Kingsmouth", "Larkspur", "Marden",
    "Nystead", "Oldcastle", "Pemberton", "Ravensbourne", "Sallowes", "Tilling",
    "Underhill", "Verity", "Wetherby", "Yardley", "Ashdown", "Brambletye", "Coburn",
    "Danforth", "Eastby", "Felgate", "Granger", "Halyburton", "Ingoldby", "Jessop",
    "Kendal", "Lockhart", "Marchmont", "Neaves", "Ockleston", "Prentice", "Rudge",
    "Spenlow", "Titherington", "Vane",
]

# subject -> (shelfmark code, noun bank)
SUBJECTS = [
    ("Natural History", "NH", [
        "Natural History", "Miscellany", "Observations", "Remarks", "Studies", "Zoology",
        "Comparative Anatomy", "Quadrupeds", "Reptiles", "Instinct", "Wild Habits",
        "The Naturalist's Cabinet"]),
    ("Botany & Gardening", "BOT", [
        "Botany", "Horticulture", "Floriculture", "The Flower Garden", "The Kitchen Garden",
        "The Greenhouse", "Herbarium", "Propagation", "Hybridising", "Forcing", "The Rockery",
        "Grasses", "Fungi", "The Cultivator"]),
    ("Ornithology", "ORN", [
        "Ornithology", "British Birds", "Water-Fowl", "Song-Birds", "Birds of Passage",
        "Nests and Eggs", "Plumage", "Migration", "The Aviary", "Field Ornithology"]),
    ("Entomology", "ENT", [
        "Entomology", "Insects", "Butterflies", "Moths", "Beetles", "Lepidoptera",
        "Insect Architecture", "The Cabinet of Insects", "Local Insects", "Metamorphoses"]),
    ("Mineralogy & Geology", "GEO", [
        "Mineralogy", "Geology", "Fossils", "Organic Remains", "Crystals", "Minerals",
        "Strata", "Mines", "Geological Surveys", "Volcanos"]),
    ("Astronomy", "AST", [
        "Astronomy", "The Heavens", "Celestial Motions", "The Telescope", "Planets",
        "Comets", "Eclipses", "The Star-Maps", "Practical Astronomy", "Astronomical Tables"]),
    ("Exploration & Cartography", "EXP", [
        "Voyages", "Travels", "Discoveries", "Navigation", "Charts", "Maps",
        "Circumnavigations", "The Polar Seas", "Geographical Memoirs", "Hydrography"]),
    ("Natural Philosophy", "PHY", [
        "Natural Philosophy", "Electricity", "Magnetism", "Optics", "Pneumatics",
        "Hydrostatics", "Mechanics", "Experimental Philosophy", "The Mechanical Powers",
        "Gravity"]),
    ("Chemistry", "CHE", [
        "Chemistry", "Experimental Chemistry", "Assaying", "Metallurgy", "Gases",
        "Fermentation", "Dyes", "The Useful Arts", "Mineral Chemistry", "The Laboratory"]),
    ("Medicine", "MED", [
        "Medicine", "Surgery", "Materia Medica", "Dispensatory", "Epidemics",
        "Mineral Waters", "Midwifery", "The Practice of Physic", "Anatomy"]),
    ("History & Antiquities", "HIS", [
        "History", "Annals", "Chronicles", "Antiquities", "Records", "Monastic Remains",
        "Castles", "Charters", "Heraldry", "Numismatics"]),
    ("Travel & Topography", "TRV", [
        "Travels", "Itinerary", "Scenery", "Topography", "Remarkable Places",
        "Watering Places"]),
    ("Biography & Memoirs", "BIO", [
        "Memoirs", "Letters", "Correspondence", "Biography", "Eminent Persons", "Diaries",
        "Journals", "Eulogies"]),
    ("Philosophy & Metaphysics", "PHI", [
        "Philosophy", "Metaphysics", "Ethics", "Moral Philosophy", "Logic",
        "The Human Mind", "Rhetoric"]),
    ("Theology & Divinity", "THE", [
        "Divinity", "Sermons", "Theology", "Practical Divinity", "Commentaries",
        "The Evidences", "Devotions", "Homilies"]),
    ("Poetry & Drama", "POE", [
        "Poetry", "Poems", "Odes", "Essays", "Lyrics", "Tragedies", "Comedies"]),
    ("Music", "MUS", [
        "Music", "Sacred Music", "Psalmody", "The Organ", "Counterpoint", "Composition",
        "Harmony"]),
    ("Architecture", "ARC", [
        "Architecture", "Ornament", "The Art of Building", "Public Buildings",
        "Country Seats", "The Orders"]),
    ("Agriculture", "AGR", [
        "Agriculture", "The Farmer's Calendar", "Stock", "Manures", "Drainage",
        "Rotations", "Rural Economy"]),
]

ADJECTIVES = [
    "Curious", "Complete", "General", "Universal", "Experimental", "Practical",
    "Familiar", "Elegant", "Copious", "Select", "Useful", "Modern", "Accurate",
    "Philosophical", "Natural", "Historical", "Illustrated", "Enlarged", "Improved",
    "Correct", "True", "New",
]

PLACES = [
    "the Seacoast", "the Northern Counties", "the Levant", "the Baltic", "the Alps",
    "the Pyrenees", "the Highlands", "the Hudson", "the Ganges", "the Amazon",
    "the Nile", "the Danube", "the Rhine", "the Mediterranean", "the Western Isles",
    "the Hebrides", "the Fens", "the Weald", "the Lake District", "the Severn",
    "the Cornish Coast", "the Sahara", "the Pacific", "the Backwoods",
]

FORMS = [
    "Introduction", "Guide", "Companion", "Treatise", "Manual", "Discourse",
    "Sketches", "Notes", "Vade-Mecum",
]

TEMPLATES = [
    "The {adj} {noun}",
    "The {adj} {noun} of {place}",
    "{noun} and {noun2}",
    "Meditations on {noun}",
    "Notes on the {noun} of {place}",
    "A {adj} Account of {place}",
    "{noun}: or, a {adj} {form}",
    "The Complete {form} on {noun}",
    "{noun} of {place}",
    "The {adj} {noun}, in Two Parts",
]

CITIES = [
    "London", "Edinburgh", "Dublin", "Paris", "Leipzig", "Amsterdam", "Boston",
    "Philadelphia", "New York", "Glasgow", "York", "Norwich", "Exeter", "Cambridge",
    "Oxford", "Bristol",
]

PRINT_TEMPLATES = [
    "Printed for {name}, {city}",
    "Printed by {name}, {city}",
    "Sold by {name}, {city}",
    "Printed for the author, and sold by {name}, {city}",
    "{name}, {city}, printer",
]

BINDINGS = [
    "Bound in contemporary calf, spine gilt in compartments",
    "Original boards, rebacked, with sparse pencilled annotations",
    "Half calf and marbled boards, the spine faded",
    "Full morocco, joints cracked but holding firm",
    "Contemporary sheep, expertly rebacked in the nineteenth century",
    "Original printed wrappers, unopened",
    "Full calf, edges untrimmed",
    "Vellum over boards, this copy wanting the frontispiece",
]

PROVENANCE = [
    "From the library of {owner}, whose bookplate is to the front paste-down",
    "With the provenance of the {owner} library, sold at its dispersal",
    "Bears the ownership signature of {owner}",
    "From a private country-house library, thinned in recent decades",
    "With an early presentation inscription from the author to {owner}",
]

CONDITION = [
    "A clean, tall copy throughout",
    "The first gathering lifted, otherwise sound",
    "Occasional browning, not affecting the text",
    "With the half-title and terminal blank lacking",
    "Plate-offsetting from the endpapers, else fresh",
]

PLATES = [
    "With {n} hand-coloured plates",
    "With {n} plates, some folding",
    "Illustrated with {n} woodcuts in the text",
    "Including {n} tinted lithographs after drawings by the author",
    "With {n} engraved vignettes",
]

REVIEW_TEXTS = [
    "A handsome, sound copy; the plates alone are worth the journey to collect it.",
    "Dense in the middle chapters, but the author's eye for detail is remarkable.",
    "The most clear-headed account of its subject that I have read in years.",
    "Beautifully produced. My only complaint is the index, which is thinner than it should be.",
    "I borrowed it for an afternoon and lost the evening. A proper discovery.",
    "The marginal annotations in this copy are half the value; someone kept a conversation with the text.",
    "Accurate but dry. Keep it for reference, and borrow the newer account instead.",
    "The folding chart alone makes this worth reserving. Plan your reading around it.",
    "A rare example of an author who knew when to stop. Every chapter earns its place.",
    "Strong on method, weaker on conclusion — but what a method.",
    "The binding has survived three centuries with more dignity than I have.",
    "Not for the casual reader. Rewarding, patiently, for the persistent one.",
    "I have read two other editions; this is the one that belongs on your shelf.",
    "Occasionally tedious, occasionally brilliant, never dull for long.",
    "The author's preface is better than the book, which is saying something.",
    "A perfect travelling companion: small enough for the pocket, substantial enough for the mind.",
]


# ------------------------------------------------------------------ generators

def make_author(rng):
    return f"{rng.choice(FIRSTS)} {rng.choice(LASTS)}"


def make_title(rng, nouns, seen):
    for _ in range(60):
        noun = rng.choice(nouns)
        noun2 = rng.choice(nouns)
        while noun2 == noun:
            noun2 = rng.choice(nouns)
        template = rng.choice(TEMPLATES)
        adj = rng.choice(ADJECTIVES)
        title = template.format(
            adj=adj, noun=noun, noun2=noun2,
            place=rng.choice(PLACES), form=rng.choice(FORMS),
        )
        if template.startswith("A {"):
            title = ("An " if adj[0] in "AEIOU" else "A ") + title[2:]
        if title not in seen:
            seen.add(title)
            return title
    raise RuntimeError("could not generate a unique title")


def make_description(rng, owner):
    return " ".join([
        f"{rng.choice(BINDINGS)}.",
        rng.choice(PROVENANCE).format(owner=owner),
        f"{rng.choice(CONDITION)}.",
        f"{rng.choice(PLATES).format(n=rng.randint(4, 24))}.",
    ])


def make_imprint(rng):
    return rng.choice(PRINT_TEMPLATES).format(
        name=make_author(rng), city=rng.choice(CITIES)
    )


def shelfmark_for(rng, code, author):
    letter = author.rsplit(" ", 1)[-1][0].upper()
    return f"{code}-{rng.randint(1, 99)}{letter}"


# ---------------------------------------------------------------------- seed

def seed(path, n_books):
    rng = random.Random(20261207)
    today = date.today()
    init_db(path)
    db = connect(path)

    db.executemany(
        "INSERT INTO locations (name, address, opened, hours) VALUES (?,?,?,?)",
        LOCATIONS,
    )

    member_rows, emails = [], set()
    for i in range(40):
        first, last = rng.choice(FIRSTS), rng.choice(LASTS)
        email = f"{first}.{last}@example.com".lower()
        while email in emails:
            email = f"{first}.{last}{rng.randint(2, 99)}@example.com".lower()
        emails.add(email)
        member_rows.append((
            f"{first} {last}", email,
            generate_password_hash(DEMO_PASSWORD), "",
            (today - timedelta(days=rng.randint(30, 1800))).isoformat(),
        ))
    db.executemany(
        "INSERT INTO members (name, email, password_hash, card_no, joined) VALUES (?,?,?,?,?)",
        member_rows,
    )
    member_ids = [r["id"] for r in db.execute("SELECT id FROM members")]
    for i, mid in enumerate(member_ids, start=1):
        db.execute("UPDATE members SET card_no = ? WHERE id = ?", (f"THS-{1000 + i}", mid))

    seen_titles = set()
    book_rows, copy_rows = [], []
    copies_of = {}          # book_id -> [copy ids] (assigned after insert below)
    for book_no in range(1, n_books + 1):
        subject, code, nouns = rng.choice(SUBJECTS)
        author = make_author(rng)
        book_rows.append((
            make_title(rng, nouns, seen_titles), author,
            rng.randint(1650, 1910), subject, make_imprint(rng),
            rng.choices(["Common", "Scarce", "Rare", "Unique"],
                        weights=[34, 34, 23, 9])[0],
            rng.randint(72, 688),
            (today - timedelta(days=rng.randint(0, 1400))).isoformat(),
            make_description(rng, make_author(rng)),
        ))
    db.executemany(
        """INSERT INTO books (title, author, year, subject, imprint, rarity, pages,
                              acquired, description)
           VALUES (?,?,?,?,?,?,?,?,?)""",
        book_rows,
    )
    book_ids = [r["id"] for r in db.execute("SELECT id FROM books")]

    for book_id in book_ids:
        n_copies = rng.choices([1, 2, 3], weights=[46, 34, 20])[0]
        locations = rng.sample(range(1, len(LOCATIONS) + 1), n_copies)
        book_row = book_rows[book_id - 1]
        shelf = shelfmark_for(rng, dict((s, c) for s, c, _ in SUBJECTS)[book_row[3]],
                              book_row[1])
        copies_of[book_id] = []
        for loc in locations:
            db.execute(
                "INSERT INTO copies (book_id, location_id, shelf) VALUES (?,?,?)",
                (book_id, loc, shelf),
            )
            copies_of[book_id].append(db.execute("SELECT last_insert_rowid()").fetchone()[0])

    # -- loans: each member borrows a little; some copies go out on loan.
    on_shelf = {cid: True for copies in copies_of.values() for cid in copies}
    member_titles = {mid: set() for mid in member_ids}
    loan_rows = []
    for mid in rng.sample(member_ids, len(member_ids)):
        for _ in range(rng.randint(0, 4)):
            for _attempt in range(20):
                book_id = rng.choice(book_ids)
                if book_id in member_titles[mid]:
                    continue
                free = [cid for cid in copies_of[book_id] if on_shelf[cid]]
                if not free:
                    break
                borrowed = today - timedelta(days=rng.randint(1, 40))
                loan_rows.append((free[0], mid, borrowed.isoformat(),
                                  (borrowed + timedelta(days=21)).isoformat()))
                on_shelf[free[0]] = False
                member_titles[mid].add(book_id)
                break
    db.executemany(
        """INSERT INTO loans (copy_id, member_id, borrowed_on, due_on)
           VALUES (?,?,?,?)""",
        loan_rows,
    )

    # -- reservations: hold a free copy when one exists, otherwise queue.
    reserved_pairs = set()
    res_rows = []
    for _ in range(max(1, n_books // 85)):
        mid = rng.choice(member_ids)
        book_id = rng.choice(book_ids)
        if book_id in member_titles[mid] or (mid, book_id) in reserved_pairs:
            continue
        reserved_pairs.add((mid, book_id))
        free = [cid for cid in copies_of[book_id] if on_shelf[cid]]
        if free:
            state, copy_id = "ready", free[0]
            on_shelf[free[0]] = False
        else:
            state, copy_id = "queued", None
        res_rows.append((book_id, mid, copy_id, state,
                         (today - timedelta(days=rng.randint(0, 30))).isoformat()))
    db.executemany(
        """INSERT INTO reservations (book_id, member_id, copy_id, state, created_on)
           VALUES (?,?,?,?,?)""",
        res_rows,
    )

    # -- reviews on roughly half the collection.
    review_rows = []
    for book_id in book_ids:
        if rng.random() < 0.45:
            for mid in rng.sample(member_ids, rng.choices([1, 2, 3],
                                                          weights=[55, 30, 15])[0]):
                review_rows.append((
                    book_id, mid,
                    rng.choices([1, 2, 3, 4, 5], weights=[3, 7, 15, 35, 40])[0],
                    rng.choice(REVIEW_TEXTS),
                    (today - timedelta(days=rng.randint(1, 900))).isoformat(),
                ))
    db.executemany(
        """INSERT INTO reviews (book_id, member_id, rating, text, written_on)
           VALUES (?,?,?,?,?)""",
        review_rows,
    )

    db.commit()
    check_invariants(db, n_books)
    counts = {
        t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        for t in ("books", "copies", "members", "loans", "reservations", "reviews")
    }
    db.close()
    return counts


INVARIANTS = [
    ("copy loaned twice",
     """SELECT copy_id FROM loans WHERE returned_on IS NULL
        GROUP BY copy_id HAVING COUNT(*) > 1"""),
    ("copy loaned and held",
     """SELECT l.copy_id FROM loans l JOIN reservations r ON r.copy_id = l.copy_id
        WHERE l.returned_on IS NULL AND r.state = 'ready'"""),
    ("ready reservation without a copy",
     """SELECT id FROM reservations WHERE state = 'ready' AND copy_id IS NULL"""),
    ("queued reservation holding a copy",
     """SELECT id FROM reservations WHERE state = 'queued' AND copy_id IS NOT NULL"""),
    ("member over the lending limit",
     """SELECT member_id FROM loans WHERE returned_on IS NULL
        GROUP BY member_id HAVING COUNT(*) > 5"""),
    ("member with a loan and a reservation on one title",
     """SELECT l.member_id FROM loans l JOIN copies c ON c.id = l.copy_id
        JOIN reservations r ON r.book_id = c.book_id AND r.member_id = l.member_id
        WHERE l.returned_on IS NULL"""),
]


def check_invariants(db, n_books):
    n_books_actual = db.execute("SELECT COUNT(*) FROM books").fetchone()[0]
    if n_books_actual < n_books:
        raise SystemExit(f"only {n_books_actual} books seeded, expected {n_books}")
    for name, sql in INVARIANTS:
        rows = db.execute(sql).fetchall()
        if rows:
            raise SystemExit(f"invariant violated: {name} ({len(rows)} rows)")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Seed the library database.")
    ap.add_argument("--db", default=str(DEFAULT_DB), help="database path")
    ap.add_argument("--books", type=int, default=DEFAULT_BOOKS,
                    help=f"number of titles to seed (default {DEFAULT_BOOKS})")
    ap.add_argument("--reset", action="store_true", help="replace any existing data")
    args = ap.parse_args(argv)

    path = Path(args.db)
    if args.reset:
        for suffix in ("", "-wal", "-shm"):
            Path(str(path) + suffix).unlink(missing_ok=True)
    init_db(path)
    probe = connect(path)
    existing = probe.execute("SELECT COUNT(*) FROM books").fetchone()[0]
    probe.close()
    if existing and not args.reset:
        sys.exit(f"{path} already holds {existing} books; pass --reset to reseed.")

    counts = seed(path, args.books)
    print("Seeded:")
    for table, n in counts.items():
        print(f"  {n:>6} {table}")
    print(f"Demo member password: {DEMO_PASSWORD!r}")
    print("Done.")


if __name__ == "__main__":
    main()