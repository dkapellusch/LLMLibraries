"""Seed the Athenaeum with a plausible private library.

Usage:  python seed.py [--db library.db]

Deterministic (fixed RNG seed): 5,200 titles across 16 subjects and four
reading rooms, member accounts, loans, queues, and member notes.
Every seeded member shares the password in README.
"""

import argparse
import random
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path

from werkzeug.security import generate_password_hash

from athenaeum.db import SCHEMA

SEED = 20261201
BOOK_COUNT = 5200
MEMBER_PASSWORD = "booklight"

rng = random.Random(SEED)

LOCATIONS = [
    ("Bond Street Vault", "12 Bond Street, Mayfair", "Members: Tue–Sat, 10–6"),
    ("Fen End Reading Room", "3 Horseferry Lane, Westminster", "Members: Mon–Fri, 9–5"),
    ("Hollow Mill Depot", "Mill Way, Chalgrove", "Members: Sat 10–2, and by appointment"),
    ("Cathedral Close Library", "9 Canonry, Norwich", "Members: Wed–Sun, 11–4"),
]

SUBJECTS = [
    "Alchemy", "Antiquities", "Astronomy", "Bell Arts", "Bestiaries",
    "Botany", "Cartography", "Divinity", "Heraldry", "Law",
    "Medicine", "Natural History", "Philosophy", "Poetry & Drama",
    "Voyages & Travels", "Typography",
]

FIRSTS = [
    "Aldous", "Rowland", "Margaret", "Tobia", "Elinor", "Casper", "Beatrix",
    "Otto", "Wilhelmina", "Ambrose", "Lucy", "Bartholomew", "Sylvia", "Ernest",
    "Josephine", "Hugo", "Clara", "Desmond", "Rosalind", "Percival", "Harriet",
    "Lionel", "Winifred", "Cornelius", "Adelaide", "Emmett", "Prudence",
    "Alaric", "Maud", "Theodore", "Vivien", "Gregory", "Imogen", "Basil",
    "Hester", "Rupert", "Cecily", "Miles", "Florence", "Clement",
]

SURNAMES = [
    "Blackwood", "Verhoeven", "Ashcombe", "Trelawney", "Marchand", "Ovando",
    "Kestrel", "Brandt", "Wolseley", "Fenwick", "Aldridge", "Pym", "Sotelo",
    "Carew", "Nightingal", "Vane", "Hallowell", "Reis", "Cotton", "Dunmore",
    "Lisle", "Grieve", "Mordaunt", "Pemberton", "Vaux", "Strangways", "Ives",
    "Kinsolving", "Aubrey", "Huth", "Gentilis", "Roe", "Thornbury", "Vaughan",
    "Kett", "Hedworth", "Laming", "Sowden", "Byng", "Carteret", "Absolon",
    "Wren", "Nash", "Colenso", "Doughty", "Fowle", "Garneys", "Helyar",
]

NOUNS = [
    "Shadow", "Salt", "Mirrors", "Clocks", "Comets", "Bees", "Gardens",
    "Monsters", "Maps", "Silences", "Labyrinths", "Moons", "Engines",
    "Relics", "Rivers", "Birds", "Tides", "Stones", "Dreams", "Fortress",
    "Temple", "Library", "Spectres", "Weathers", "Fishes", "Ink", "Bells",
    "Fires", "Roads", "Islands", "Machines", "Emblems", "Portraits",
    "Catalogues", "Meridians", "Ants", "Clouds", "Foundries", "Minerals",
    "Oracles", "Mazes", "Lighthouses", "Serpents", "Mills", "Alphabets",
    "Mummies", "Balloons", "Towers", "Harbours", "Wells",
]

ADJECTIVES = [
    "Invisible", "Wandering", "Secret", "Melancholy", "Perpetual", "Hidden",
    "Nocturnal", "Singular", "Civil", "Natural", "Universal", "Solitary",
    "Remarkable", "Forgotten", "Celestial", "Rustic", "Mathematical",
    "Poetical", "False", "True", "Living", "Dead", "Marble", "Paper",
    "Travelling", "Absent", "Present", "Obscure", "Plain", "Common-Place",
    "Unnatural", "Particular", "General", "Local", "Domestic", "Foreign",
    "Public", "Private", "Ephemeral", "Paternal",
]

PLACES = [
    "Arcadia", "New Albion", "Thule", "Serendip", "Cathay", "Hesperia",
    "Numidia", "Cambria", "Batavia", "Illyricum", "Melinda", "Tartary",
    "Lydia", "Zara", "Beni", "Cyclades", "Dacia", "Galla", "Ophir", "Paracambu",
    "Melanchthon's Country", "Utopia", "Nova Atlantis", "Romany", "Cimbria",
    "Gotland", "Hyperborea", "Avalon", "Saba", "Nemeta",
]

KINDS = [
    "Account", "Enquiry", "Survey", "Chronicle", "Manual", "Compendium",
    "Dialogues", "History", "Treatise", "Commentary", "Journal", "Register",
]

TOPICS = [
    "the Motion of Sap", "Floating Bodies", "Comets and their Portents",
    "the Marine Flux", "Solar Eclipses", "the Nature of Fog", "Musick",
    "the Education of Horses", "the Trade of Mirrors", "Dreams and Their Causes",
    "the Structure of Hives", "the Circulation of Blood", "Machines of Motion",
    "the Colours of Dusk", "the Growth of Crystals", "the Nature of Sleep",
    "the Making of Maps", "the Art of Fugue",
    "the Doctrine of Signs", "the Order of Shellfish", "the Nature of Fire",
    "the Education of Children", "the Nature of Rain", "the Method of Flowers",
]

# -- text generation ---------------------------------------------------------

def make_titles(n):
    """n unique titles from pattern families."""
    seen, out = set(), []
    while len(out) < n:
        p = rng.randrange(9)
        noun, adj, place = rng.choice(NOUNS), rng.choice(ADJECTIVES), rng.choice(PLACES)
        kind, topic = rng.choice(KINDS), rng.choice(TOPICS)
        if p == 0:
            t = f"{noun} of {place}"
        elif p == 1:
            t = f"The {adj} {noun}"
        elif p == 2:
            t = f"A {kind} on {topic}"
        elif p == 3:
            t = f"{rng.choice(NOUNS)}: A {kind} of {rng.choice(PLACES)}"
        elif p == 4:
            t = f"On the {rng.choice(NOUNS)} of {place}"
        elif p == 5:
            t = f"Voyages toward {place}"
        elif p == 6:
            t = f"The {place} {rng.choice(['Companion', 'Ledger', 'Meridian', 'Herbarium', 'Bestiary', 'Gazetteer'])}"
        elif p == 7:
            t = f"{noun}, {rng.choice(NOUNS)} and Other " \
                f"{rng.choice(['Enquiries', 'Papers', 'Remarks', 'Nights'])}"
        else:
            t = f"The {adj} {rng.choice(['Century', 'Calendar', 'Arsenal', 'Court', 'Inheritance', 'Elegy'])}"
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


EDITIONS = [
    "First edition; one of {n} printed on laid paper.",
    "Second edition, revised by the author; half-title present.",
    "The best edition, with the errata leaf.",
    "Printed for the Society of Antiquaries; subscription copy.",
    "Posthumous edition, edited from the author's manuscripts.",
    "First edition of the author's principal work.",
    "Private printing, limited to {n} copies.",
    "Standard edition, with the plates before lettering.",
]

CONDITIONS = [
    "Contemporary calf, rebacked with the original spine laid down.",
    "Maroon morocco, gilt; all edges gilt; slight rubbing to the joints.",
    "Original boards, unrestored; a shade sunned.",
    "Signed blue paper covers, as issued; exceptionally fresh.",
    "Eighteenth-century vellum; a little cockled.",
    "Tree-calf, red morocco lettering pieces; hinges firm.",
    "Pigskin over boards; brass clasps lacking.",
]

PROVENANCE = [
    "From the library of {name}, with armorial bookplate.",
    "Presentation inscription from {name}, the author's namesake.",
    "Eighteenth-century bookseller's catalogue note in the first blank.",
    "Book ticket of a Bath circulating library.",
    "From the cabinet of {name}; their pencil annotations throughout.",
    "Given to the Athenaeum by an anonymous donor, 2009.",
    "Bought from the dispersal of the {name} collection.",
    "Marginal signatures of three earlier readers.",
]

REVIEW_BODIES = [
    "Collation complete and unusually clean. Worth the walk alone.",
    "The plates are worth a long look; the text is stiffer than its reputation.",
    "I spent three evenings in it and learned more than I expected.",
    "A curious, generous book. The marginal hand makes it rarer than the printing.",
    "Read the appendix first; the argument snaps into place there.",
    "Dense, occasionally wrong, always interesting.",
    "Better copies exist, but this one reads beautifully.",
    "The author's best chapter is buried in the second volume. Push through.",
    "Exactly as described. Quietly magnificent binding.",
    "Overrated by its admirers; still, that final chapter.",
    "Borrowed it for one chapter and kept it three weeks.",
    "The maps are the reason. Sit with them before you read a word.",
    "A working book, not a showpiece — the gutters cracked with use.",
    "More footnotes than text, and the footnotes are the text.",
    "Charming, slight, and entirely enjoyable.",
]


def sentence(fragments):
    f = rng.choice(fragments)
    n = rng.choice([50, 75, 100, 125, 150, 200, 250, 300])
    return f.format(n=n, name=f"{rng.choice(FIRSTS)} {rng.choice(SURNAMES)}")


def description():
    return "".join(
        f"<p>{p}</p>"
        for p in (sentence(EDITIONS), sentence(CONDITIONS), sentence(PROVENANCE))
    )


def member_names(n):
    seen, out = set(), []
    while len(out) < n:
        name = f"{rng.choice(FIRSTS)} {rng.choice(SURNAMES)}"
        if name not in seen:
            seen.add(name)
            out.append(name)
    return out


# -- seeding ------------------------------------------------------------------

def seed(db_path):
    global rng
    rng = random.Random(SEED)
    db_path = Path(db_path)
    db_path.unlink(missing_ok=True)
    db = sqlite3.connect(db_path)
    db.executescript(SCHEMA.read_text())
    db.execute("PRAGMA foreign_keys = ON")
    today = date.today()
    now = datetime.now()

    # locations
    db.executemany("INSERT INTO locations (name, address, hours) VALUES (?,?,?)", LOCATIONS)

    # members: member 1 is the demo account
    pw = generate_password_hash(MEMBER_PASSWORD, method="pbkdf2:sha256:10000")
    db.execute(
        "INSERT INTO members (name, email, pass_hash, joined) VALUES (?,?,?,?)",
        ("Ada Quill", "demo@athenaeum.example", pw, "2019-03-11"),
    )
    domains = ["post.example", "mailbox.example", "reading.example", "union.example"]
    members = [("Ada Quill", "demo@athenaeum.example")]
    for name in member_names(59):
        email = (
            f"{name.split()[0].lower()}.{name.split()[1].lower()}"
            f"{rng.randrange(7, 999)}@{rng.choice(domains)}"
        )
        joined = (today - timedelta(days=rng.randrange(200, 3600))).isoformat()
        db.execute(
            "INSERT INTO members (name, email, pass_hash, joined) VALUES (?,?,?,?)",
            (name, email, pw, joined),
        )
        members.append((name, email))

    # books + copies
    titles = make_titles(BOOK_COUNT)
    authors = [f"{rng.choice(FIRSTS)} {rng.choice(SURNAMES)}" for _ in titles]
    books, copies = [], []
    for i, title in enumerate(titles):
        year = rng.randrange(1455, 1941)
        rarity = "rare" if year < 1640 else "scarce" if year < 1800 else "common"
        loc_id = rng.choice([1, 2, 3, 4, 1, 2, 3])  # weighted towards first two rooms
        shelf = f"{rng.choice('BFHC')} {rng.randrange(1, 990)}." \
                f"{rng.choice('abcdefgh')}.{rng.randrange(1, 60)}"
        books.append((title, authors[i], year, rng.choice(SUBJECTS), rarity,
                      loc_id, shelf, description()))
    db.executemany(
        "INSERT INTO books (title, author, year, subject, rarity, location_id,"
        " shelfmark, description) VALUES (?,?,?,?,?,?,?,?)",
        books,
    )
    for book_id in range(1, BOOK_COUNT + 1):
        n = rng.choices([1, 2, 3, 4], weights=[35, 40, 18, 7])[0]
        copies += [(book_id,) for _ in range(n)]
    db.executemany("INSERT INTO copies (book_id, status) VALUES (?,'available')", copies)

    # open loans — kept under the 3-loan cap so members can also queue titles
    copy_ids = list(range(1, db.execute("SELECT COUNT(*) FROM copies").fetchone()[0] + 1))
    rng.shuffle(copy_ids)
    member_ids = list(range(1, len(members) + 1))
    active = {mid: 0 for mid in member_ids}
    loans = 0
    for copy_id in copy_ids[:160]:
        mid = rng.choice(member_ids)
        if active[mid] >= 2:
            continue
        book_id = db.execute(
            "SELECT book_id FROM copies WHERE id = ?", (copy_id,)
        ).fetchone()[0]
        if rng.random() < 0.08:  # overdue: due a while ago
            due = (today - timedelta(days=rng.randrange(3, 30))).isoformat()
        else:
            due = (today + timedelta(days=rng.randrange(1, 28))).isoformat()
        renewals = rng.choices([0, 1, 2], weights=[7, 2, 1])[0]
        cur = db.execute(
            "INSERT INTO loans (book_id, copy_id, member_id, due, renewals)"
            " VALUES (?,?,?,?,?)",
            (book_id, copy_id, mid, due, renewals),
        )
        db.execute(
            "UPDATE copies SET status='checked_out', loan_id=?, held_for=NULL"
            " WHERE id=?",
            (cur.lastrowid, copy_id),
        )
        active[mid] += 1
        loans += 1

    # closed loans (history)
    history_ids = copy_ids[1000:1300]
    for copy_id in history_ids:
        mid = rng.choice(member_ids)
        book_id = db.execute(
            "SELECT book_id FROM copies WHERE id = ?", (copy_id,)
        ).fetchone()[0]
        taken = today - timedelta(days=rng.randrange(30, 400))
        due_dt = taken + timedelta(days=28)
        returned = due_dt + timedelta(days=rng.randrange(-20, 9))
        db.execute(
            "INSERT INTO loans (book_id, copy_id, member_id, due, renewals, returned_at)"
            " VALUES (?,?,?,?,?,?)",
            (book_id, copy_id, mid, due_dt.isoformat(), rng.randint(0, 1),
             returned.strftime("%Y-%m-%d %H:%M:%S")),
        )

    # hold queues (max 5 active holds per member, like the app enforces)
    rng.shuffle(copy_ids)
    queued = set()
    holds_held = {mid: 0 for mid in member_ids}
    queue_targets = rng.sample(range(1, BOOK_COUNT + 1), 500)
    for book_id in queue_targets:
        for _ in range(rng.choices([1, 2, 3, 4], weights=[5, 3, 2, 1])[0]):
            mid = rng.choice(member_ids)
            key = (book_id, mid)
            if key in queued or holds_held[mid] >= 5:
                continue
            if active[mid] >= 3 or db.execute(
                "SELECT 1 FROM loans WHERE book_id=? AND member_id=?"
                " AND returned_at IS NULL", (book_id, mid),
            ).fetchone():
                continue
            queued.add(key)
            holds_held[mid] += 1
            placed = now - timedelta(days=rng.randrange(1, 30), minutes=rng.randrange(1440))
            db.execute(
                "INSERT INTO holds (book_id, member_id, placed_at) VALUES (?,?,?)",
                (book_id, mid, placed.strftime("%Y-%m-%d %H:%M:%S")),
            )

    # a copy of the catalogue has come back since: allocate holds -> notices
    queue_books = {bid for bid, _ in queued}
    notices = 0
    for book_id in queue_books:
        holds = db.execute(
            "SELECT id, member_id FROM holds WHERE book_id=? AND released_at IS NULL"
            " ORDER BY placed_at, id", (book_id,),
        ).fetchall()
        for hid, mid in holds:
            if db.execute(
                "SELECT 1 FROM copies WHERE book_id=? AND held_for=? AND status='held'",
                (book_id, mid),
            ).fetchone():
                continue
            copy = db.execute(
                "SELECT id FROM copies WHERE book_id=? AND status='available'"
                " ORDER BY id LIMIT 1", (book_id,),
            ).fetchone()
            if not copy:
                break
            db.execute("UPDATE copies SET status='held', held_for=? WHERE id=?",
                       (mid, copy[0]))
            book = db.execute(
                "SELECT b.title, b.author, l.name AS loc FROM books b"
                " JOIN locations l ON l.id=b.location_id WHERE b.id=?", (book_id,),
            ).fetchone()
            placed = db.execute("SELECT placed_at FROM holds WHERE id=?", (hid,)).fetchone()[0]
            db.execute(
                "INSERT INTO notices (member_id, body, created_at) VALUES (?,?,?)",
                (mid,
                 f"“{book[0]}” by {book[1]} — a copy is set aside for you at"
                 f" {book[2]}.",
                 placed),
            )
            notices += 1

    # reviews
    reviewed = set()
    for _ in range(1800):
        book_id = rng.randrange(1, BOOK_COUNT + 1)
        mid = rng.choice(member_ids)
        if (book_id, mid) in reviewed:
            continue
        reviewed.add((book_id, mid))
        rating = rng.choices([1, 2, 3, 4, 5], weights=[1, 2, 4, 6, 7])[0]
        when = (now - timedelta(days=rng.randrange(1, 1500))).strftime("%Y-%m-%d %H:%M:%S")
        db.execute(
            "INSERT INTO reviews (book_id, member_id, rating, body, created_at)"
            " VALUES (?,?,?,?,?)",
            (book_id, mid, rating, rng.choice(REVIEW_BODIES), when),
        )

    # guarantee the demo account has something to see on day one
    demo = 1
    open_demo = db.execute(
        "SELECT COUNT(*) FROM loans WHERE member_id=? AND returned_at IS NULL",
        (demo,),
    ).fetchone()[0]
    for _ in range(max(0, 2 - open_demo)):
        candidates = db.execute(
            "SELECT id, book_id FROM copies WHERE status='available' LIMIT 400"
        ).fetchall()
        copy = rng.choice(candidates)
        cur = db.execute(
            "INSERT INTO loans (book_id, copy_id, member_id, due) VALUES (?,?,?,?)",
            (copy[1], copy[0], demo, (today + timedelta(days=17)).isoformat()),
        )
        db.execute(
            "UPDATE copies SET status='checked_out', loan_id=? WHERE id=?",
            (cur.lastrowid, copy[0]),
        )
    if not db.execute(
        "SELECT 1 FROM holds WHERE member_id=? AND released_at IS NULL"
        " AND satisfied_at IS NULL", (demo,),
    ).fetchone():
        target = db.execute(
            "SELECT b.id FROM books b WHERE NOT EXISTS (SELECT 1 FROM copies c"
            " WHERE c.book_id = b.id AND c.status = 'available') LIMIT 1",
        ).fetchone()
        if target:
            db.execute(
                "INSERT INTO holds (book_id, member_id, placed_at) VALUES (?,?,?)",
                (target[0], demo, (now - timedelta(days=6)).strftime("%Y-%m-%d %H:%M:%S")),
            )

    db.commit()
    counts = {
        "members": len(members),
        "books": BOOK_COUNT,
        "copies": len(copies),
        "open loans": loans,
        "reviews": len(reviewed),
        "queued holds": len(queued),
        "notices": notices,
    }
    db.close()
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default="library.db")
    args = parser.parse_args()
    result = seed(args.db)
    print("Seeded:", ", ".join(f"{v} {k}" for k, v in result.items()))
    print(f"Sign in as demo@athenaeum.example / {MEMBER_PASSWORD}")
