"""Seed the Ashdown Library database: locations, members, 5,000 books, copies,
loans, queues, reviews. Deterministic. Run: python seed.py"""
import datetime as dt
import itertools
import os
import random

from werkzeug.security import generate_password_hash

from app import connect, init_db

RNG_SEED = 20261201
TODAY = dt.date(2026, 12, 1)

SUBJECTS = [
    "Alchemy & the Occult", "Antiquity & Classics", "Architecture & the Arts",
    "Botany & Gardening", "Cartography & Travel", "Divinity", "History",
    "Literature", "Mathematics & Navigation", "Natural History",
    "Philosophy & Ethics", "Poetry", "Science & Medicine",
]

# title, author, year, subject — public-domain classics on the long room shelves
CURATED = [
    ("Atlas Novus", "Gerardus Mercator & Jodocus Hondius", 1636, "Cartography & Travel"),
    ("Atlas Maior", "Joan Blaeu", 1662, "Cartography & Travel"),
    ("The Principall Navigations", "Richard Hakluyt", 1589, "Cartography & Travel"),
    ("A New Voyage Round the World", "William Dampier", 1697, "Cartography & Travel"),
    ("The Newe World", "Johannes de Laet", 1630, "Cartography & Travel"),
    ("The Commentaries of Caesar", "Gaius Julius Caesar", 1600, "Antiquity & Classics"),
    ("The Xv Bookes of the Metamorphosis", "Ovid (trans. Golding)", 1567, "Antiquity & Classics"),
    ("The Works of Homer, Translated by Chapman", "Homer (trans. George Chapman)", 1615, "Antiquity & Classics"),
    ("Vitruvius Britannicus", "Colen Campbell", 1715, "Architecture & the Arts"),
    ("The Four Books of Architecture", "Andrea Palladio (trans. Leoni)", 1715, "Architecture & the Arts"),
    ("Theatrum Chemicum Britannicum", "Elias Ashmole", 1652, "Alchemy & the Occult"),
    ("Atalanta Fugiens", "Michael Maier", 1618, "Alchemy & the Occult"),
    ("Mutus Openus", "Anonymous", 1677, "Alchemy & the Occult"),
    ("The Herball or Generall Historie of Plantes", "John Gerard", 1597, "Botany & Gardening"),
    ("Hortus Floridus", "Crispijn de Passe", 1614, "Botany & Gardening"),
    ("Flora Londinensis", "William Curtis", 1777, "Botany & Gardening"),
    ("Holinshed's Chronicles", "Raphael Holinshed", 1587, "History"),
    ("The Annals of the World", "James Ussher", 1650, "History"),
    ("The History of Scotland", "Hector Boece", 1536, "History"),
    ("Mr. William Shakespeares Comedies, Histories, & Tragedies", "William Shakespeare", 1623, "Literature"),
    ("The History of the Quixote", "Miguel de Cervantes (trans. Shelton)", 1620, "Literature"),
    ("Gulliver's Travels", "Jonathan Swift", 1726, "Literature"),
    ("The Life and Adventures of Robinson Crusoe", "Daniel Defoe", 1719, "Literature"),
    ("The Arabian Nights Entertainments", "trans. Antoine Galland", 1706, "Literature"),
    ("The Mysteries of Udolpho", "Ann Radcliffe", 1794, "Literature"),
    ("The Tragical History of Doctor Faustus", "Christopher Marlowe", 1604, "Literature"),
    ("The Works", "Ben Jonson", 1640, "Literature"),
    ("The Faerie Queene", "Edmund Spenser", 1590, "Poetry"),
    ("Paradise Lost", "John Milton", 1667, "Poetry"),
    ("The Poems of Mr. John Milton", "John Milton", 1645, "Poetry"),
    ("Lyrical Ballads", "Wordsworth & Coleridge", 1798, "Poetry"),
    ("Songs of Innocence and of Experience", "William Blake", 1794, "Poetry"),
    ("The Vision of Pierce Ploughman", "William Langland", 1561, "Poetry"),
    ("The Mirror for Magistrates", "William Baldwin (ed.)", 1563, "Poetry"),
    ("Actes and Monuments", "John Foxe", 1563, "Divinity"),
    ("The Book of Common Prayer", "Church of England", 1662, "Divinity"),
    ("The Pilgrim's Progress", "John Bunyan", 1678, "Divinity"),
    ("The Practice of Piety", "Lewis Bayly", 1612, "Divinity"),
    ("A Call to the Unconverted", "Richard Baxter", 1658, "Divinity"),
    ("Leviathan", "Thomas Hobbes", 1651, "Philosophy & Ethics"),
    ("Two Treatises of Government", "John Locke", 1689, "Philosophy & Ethics"),
    ("An Enquiry Concerning Human Understanding", "David Hume", 1748, "Philosophy & Ethics"),
    ("The Anatomy of Melancholy", "Robert Burton", 1621, "Philosophy & Ethics"),
    ("Religio Medici", "Sir Thomas Browne", 1642, "Philosophy & Ethics"),
    ("A Vindication of the Rights of Woman", "Mary Wollstonecraft", 1792, "Philosophy & Ethics"),
    ("Almagest", "Claudius Ptolemy", 1496, "Mathematics & Navigation"),
    ("De Revolutionibus Orbum Coelestium", "Nicolaus Copernicus", 1543, "Mathematics & Navigation"),
    ("The Elements of Geometrie", "Euclid (trans. Billingsley)", 1570, "Mathematics & Navigation"),
    ("Arithmetica", "Diophantus (ed. Bachet)", 1621, "Mathematics & Navigation"),
    ("Historiarum Animalium", "Conrad Gessner", 1558, "Natural History"),
    ("The Historie of the World", "Pliny (trans. Holland)", 1601, "Natural History"),
    ("Systema Naturae", "Carl Linnaeus", 1735, "Natural History"),
    ("A History of British Birds", "Thomas Bewick", 1797, "Natural History"),
    ("The Natural History of Selborne", "Gilbert White", 1789, "Natural History"),
    ("De Humani Corporis Fabrica", "Andreas Vesalius", 1543, "Science & Medicine"),
    ("De Motu Cordis", "William Harvey", 1628, "Science & Medicine"),
    ("Micrographia", "Robert Hooke", 1665, "Science & Medicine"),
    ("Philosophiae Naturalis Principia Mathematica", "Isaac Newton", 1687, "Science & Medicine"),
]

ADJ = ["Silent", "Golden", "Hidden", "Eternal", "Solitary", "Wandering", "Ancient",
       "Distant", "Secret", "Universal", "Complete", "Illustrated", "Curious",
       "Useful", "Pious", "Pastoral", "Historical", "Mathematical", "Musical",
       "Medical", "Legal", "Rural", "Domestic", "Foreign", "Eastern", "Western",
       "Southern", "Alpine", "Floral", "Nocturnal", "Autumnal", "Winter",
       "Sequester'd", "Improving", "Entertaining", "Faithful", "Exact", "New"]
NOUN = ["Garden", "Almanack", "Mirrour", "Theater", "Cabinet", "Companion",
        "Pilot", "Grove", "Chronicle", "Commentary", "Treatise", "Discourse",
        "Meditation", "Peregrination", "Survey", "Map", "Flora", "Fauna",
        "Horology", "Perspective", "Musaeum", "Bibliotheca", "Ledger",
        "Oracle", "Beacon", "Schedule", "System", "Plan", "Scheme", "History",
        "Narrative", "Journal", "Tour", "Description", "Account", "Collection"]
THEME = ["the Human Mind", "the Stars", "the Sea", "the Earth", "the Passions",
         "the English Counties", "the Heavens", "the Balance", "the Tides",
         "the Forest", "Time", "Death", "the Rainbow", "the Antipodes",
         "the Muses", "Silence", "the Seasons", "the South-Sea Islands",
         "the Hills", "the River Ouse", "the Night", "the Hills of Derbyshire",
         "the Corn Coast", "the Northern Isles", "the Human Body", "the Wind"]

PATTERNS = [
    "The {a} {n}", "{n} of {t}", "A Treatise on {t}", "Meditations on {t}",
    "A New {n} of {t}", "The {n} of {t}: A Companion for the Curious",
    "{t}: A Poem", "Remarks upon the {n} of {t}",
    "The {a} {n} of {t}", "{n}: or, A Faithful Account of {t}",
    "A Plain and Easy {n} of {t}", "The Curious {n}: Shewing the Order of {t}",
]

GIVEN = ["Thomas", "Edward", "Mary", "Rachel", "William", "Anne", "John",
         "Elizabeth", "Henry", "Margaret", "Charles", "Sarah", "Richard",
         "Catherine", "Robert", "Isabel", "Nathaniel", "Hester", "Hugh",
         "Judith", "Simon", "Walter", "Alice", "Ralph", "Bridget",
         "Francis", "Dorothy", "Laurence", "Prudence", "Giles", "Winifred"]
SURNAME = ["Browne", "Wray", "Fenwick", "Ashcombe", "Thorne", "Marlowe",
           "Vaughan", "Whitfield", "Pendleton", "Halden", "Rookwood",
           "Marsden", "Ellingham", "Craddock", "Hallowell", "Strangeways",
           "Trewin", "Vavasour", "Kingscote", "Nolotte", "Pemberton",
           "Sutcliffe", "Ingleby", "Cotton", "Yarborough", "Blakelock",
           "Wandesford", "Darcy", "Aldworth", "Hungerford"]

PHYSICAL = [
    "Half-bound calf, marbled boards; spine ruled in gilt.",
    "Contemporary vellum, gilt spine; a little rubbed.",
    "Full sheep, rebacked with the original spine laid down.",
    "Quarter morocco, original endpapers; uncut.",
    "Boards stamped in blind; worn at the corners.",
    "Tree-calf, gilt; hinges sound.",
]
PROVENANCE = [
    "Early annotations in a careful hand throughout.",
    "Bookplate of the collection; shelfmark crisp.",
    "Occasional light foxing, chiefly at the fore-edge.",
    "Slight water-stain to the lower corner, plates clean.",
    "Librarian's stamps; text remarkably fresh.",
    "A bookseller's label to the front board.",
    "From a private library, with armorial bookplate.",
]
ROLE = {
    "Cartography & Travel": ["coastlines and interior routes", "harbours and headlands", "sea-charts and sailing directions"],
    "Antiquity & Classics": ["Greek and Latin sources", "the ancients", "the classical authors"],
    "Architecture & the Arts": ["proportions and the orders", "the modern builders", "monuments ancient and modern"],
    "Alchemy & the Occult": ["the philosopher's stone", "the great work", "emblem and cypher"],
    "Botany & Gardening": ["garden plants and their virtues", "the seasons of the flower garden", "foreign roots"],
    "History": ["the records of the kingdom", "the chronicles", "state papers"],
    "Literature": ["mankind at play and at war", "the stage", "the world of letters"],
    "Poetry": ["the muse", "the human heart", "the season"],
    "Divinity": ["the conscience", "the scriptures", "the practice of devotion"],
    "Philosophy & Ethics": ["the understanding", "duty and virtue", "the passions"],
    "Mathematics & Navigation": ["numbers and measure", "the practice of navigation", "the sphere"],
    "Natural History": ["living creatures", "the cabinets of the curious", "field observation"],
    "Science & Medicine": ["the structure of the body", "experiment and demonstration", "the course of nature"],
}
GENRE = {
    "Cartography & Travel": ("A folio of charts and sailing directions", "An account of voyages"),
    "Antiquity & Classics": ("A stately folio of the classics", "A translation much read in its day"),
    "Architecture & the Arts": ("A folio of engraved plates", "A pattern-book of the orders"),
    "Alchemy & the Occult": ("An emblem-book of the alchemists", "A scarce alchemical tract"),
    "Botany & Gardening": ("A handsomely printed botanical volume", "A practical gardener's manual"),
    "History": ("A weighty chronological history", "A chronicle of earlier times"),
    "Literature": ("A lively volume of romance", "A playhouse publication of its season"),
    "Poetry": ("A quiet, finely printed book of verse", "A long poem in easy measures"),
    "Divinity": ("A well-thumbed devotional volume", "A best-selling work of devotion"),
    "Philosophy & Ethics": ("A serious work of the understanding", "A treatise on the conduct of life"),
    "Mathematics & Navigation": ("A practical manual for practitioners", "A key text of the schools"),
    "Natural History": ("An observant naturalist's volume", "A cabinet of particulars"),
    "Science & Medicine": ("A landmark of demonstration", "A working physician's book"),
}

REVIEW_OPEN = [
    "Praised on our shelves for its plates; read slowly and you are rewarded.",
    "The binding alone is worth the walk across the garden.",
    "Dense going, but the indexes are generous.",
    "Borrowed six times this season by members who know what they want.",
    "A working copy in every sense — margins made for notes.",
    "Supple prose for its century; the footnotes are half the fun.",
    "More charming than famous.",
    "The paper is in unusual condition; handle with the care we insist on.",
    "Its era shows through on every leaf.",
    "The Long Room copy; the annex volume is a poorer cousin.",
]
REVIEW_CLOSE = [
    "Highly kept.", "Recommended to newcomers.", "Worth its place in the queue.",
    "A quiet gem.", "Lending it on again immediately.",
]


def make_books(rng):
    """Unique generated (title, author, year, subject) rows after the curated ones."""
    seen = {t[0] for t in CURATED}
    combos = list(itertools.product(PATTERNS, ADJ, NOUN, THEME))
    rng.shuffle(combos)
    for pattern, a, n, t in combos:
        title = pattern.format(a=a, n=n, t=t)
        if title in seen:
            continue
        seen.add(title)
        author = f"{rng.choice(GIVEN)} {rng.choice(SURNAME)}"
        yield title, author, rng.randint(1470, 1925), rng.choice(SUBJECTS)


def make_description(title, author, year, subject, rng):
    role = rng.choice(ROLE[subject])
    genre = rng.choice(GENRE[subject])
    century = year // 100 + 1
    return (f"{genre}. {author} turns here to {role}, and this edition of "
            f"{title} carries the reader through the {year // 10 * 10}s — a {century}th-century "
            f"voice on {subject.split(' & ')[0].lower()}. "
            f"{rng.choice(PHYSICAL)} {rng.choice(PROVENANCE)}")


def main():
    rng = random.Random(RNG_SEED)
    path = os.environ.get("ASHDOWN_DB",
                          os.path.join(os.path.dirname(os.path.abspath(__file__)), "library.db"))
    if os.path.exists(path):
        os.remove(path)
    db = connect(path)
    init_db(db)

    locations = [
        ("The Long Room", "1 Ashdown Row, High Street", "Tues–Sat, 9–5, by appointment"),
        ("Vine Street Cellar", "Vine Street, behind the chapel", "Wed & Fri, 1–6"),
        ("Harbour House Annexe", "The old custom house, the quay", "Mon–Thu, 10–4"),
        ("The Fenwick Study", "Fenwick Cottage, the north gate", "Sat, 10–2"),
        ("Old Chapel Rare Books Room", "Old Chapel, Kirkgate", "Fri, 12–6"),
    ]
    db.executemany("INSERT INTO locations (name, address, hours) VALUES (?,?,?)", locations)

    pw = generate_password_hash("bookshelf")
    demo = [("eleanor@ashdown.example", "Eleanor Voss"),
            ("imogen@ashdown.example", "Imogen Hartley"),
            ("tobias@ashdown.example", "Tobias Reeve"),
            ("wilhelmina@ashdown.example", "Wilhelmina Quast")]
    for email, name in demo:
        db.execute("INSERT INTO members (email, name, password_hash, joined_at) VALUES (?,?,?,?)",
                   (email, name, pw, "2023-04-02T10:00:00"))
    for name_given, name_surname in zip(rng.sample(GIVEN, 8), rng.sample(SURNAME, 8)):
        email = f"{name_given.lower()}.{name_surname.lower()}@ashdown.example"
        db.execute("INSERT INTO members (email, name, password_hash, joined_at) VALUES (?,?,?,?)",
                   (email, f"{name_given} {name_surname}", pw, "2024-09-14T11:30:00"))
    member_ids = [r["id"] for r in db.execute("SELECT id FROM members")]
    extra_ids = member_ids[4:]  # members not holding seeded queue places

    books = list(CURATED)
    for row in make_books(rng):
        books.append(row)
        if len(books) >= 5000:
            break
    db.executemany(
        "INSERT INTO books (title, author, year, subject, description) VALUES (?,?,?,?,?)",
        [(t, a, y, s, make_description(t, a, y, s, rng)) for t, a, y, s in books])

    loc_codes = ["LR", "VS", "HH", "FS", "OC"]
    n_copies = 0
    for book_id in range(1, len(books) + 1):
        n = rng.choices((1, 2, 3), weights=(50, 35, 15))[0]
        for k, loc_id in enumerate(rng.sample(range(1, len(locations) + 1), n)):
            db.execute("INSERT INTO copies (book_id, location_id, barcode) VALUES (?,?,?)",
                       (book_id, loc_id, f"{loc_codes[loc_id - 1]}-{book_id:04d}-{k + 1}"))
            n_copies += 1

    # Three shelf-edges where every copy is out and a queue has formed.
    eleanor = db.execute("SELECT id FROM members WHERE email='eleanor@ashdown.example'").fetchone()["id"]
    imogen = db.execute("SELECT id FROM members WHERE email='imogen@ashdown.example'").fetchone()["id"]
    for title in ("Paradise Lost", "Atlas Maior", "Micrographia"):
        book_id = db.execute("SELECT id FROM books WHERE title=?", (title,)).fetchone()["id"]
        loc_id = db.execute("SELECT location_id FROM copies WHERE book_id=? ORDER BY location_id LIMIT 1",
                            (book_id,)).fetchone()["location_id"]
        copies = db.execute("SELECT id FROM copies WHERE book_id=? AND location_id=?",
                            (book_id, loc_id)).fetchall()
        for holder, c in zip(rng.sample(extra_ids, len(copies)), copies):
            since = TODAY - dt.timedelta(days=rng.randint(4, 20))
            db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due) "
                       "VALUES (?,?,?,?,?,?)",
                       (c["id"], book_id, holder, loc_id, since.isoformat(),
                        (since + dt.timedelta(days=28)).isoformat()))
            db.execute("UPDATE copies SET state='on_loan' WHERE id=?", (c["id"],))
        for i, mid in enumerate((eleanor, imogen)):
            joined = TODAY - dt.timedelta(days=4 - i)
            db.execute("INSERT INTO reservations (book_id, member_id, location_id, joined_at) "
                       "VALUES (?,?,?,?)",
                       (book_id, mid, loc_id, f"{joined}T09:00:00"))

    # Members' current shelves: one loan due soon, one overdue.
    for member, days_ago in ((eleanor, 6), (eleanor, 41), (imogen, 12)):
        row = db.execute("""SELECT c.id, c.book_id, c.location_id FROM copies c
                            WHERE c.state='available'
                              AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id)
                            ORDER BY c.id * 7919 LIMIT 1 OFFSET ?""",
                         (rng.randint(1, 900),)).fetchone()
        since = TODAY - dt.timedelta(days=days_ago)
        db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due) "
                   "VALUES (?,?,?,?,?,?)",
                   (row["id"], row["book_id"], member, row["location_id"], since.isoformat(),
                    (since + dt.timedelta(days=28)).isoformat()))
        db.execute("UPDATE copies SET state='on_loan' WHERE id=?", (row["id"],))

    # Returned history; those copies are back on the shelves.
    candidates = [r["id"] for r in db.execute(
        """SELECT c.id FROM copies c WHERE c.state='available'
           AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.copy_id=c.id)
           ORDER BY c.id * 104729 LIMIT 4000""")]
    for copy_id in rng.sample(candidates, 14):
        loan = db.execute("SELECT book_id, location_id FROM copies WHERE id=?", (copy_id,)).fetchone()
        since = TODAY - dt.timedelta(days=rng.randint(70, 160))
        db.execute("INSERT INTO loans (copy_id, book_id, member_id, location_id, since, due, returned_at) "
                   "VALUES (?,?,?,?,?,?,?)",
                   (copy_id, loan["book_id"], rng.choice(member_ids), loan["location_id"],
                    since.isoformat(), (since + dt.timedelta(days=28)).isoformat(),
                    (since + dt.timedelta(days=rng.randint(10, 27))).isoformat()))

    # Reviews: every curated title plus a random sample of the generated ones.
    reviewed = list(range(1, len(CURATED) + 1))
    reviewed += [r["id"] for r in db.execute(
        "SELECT id FROM books ORDER BY id * 15485863 LIMIT 200")]
    seen_pairs = set()
    for book_id in reviewed:
        for member_id in rng.sample(member_ids, rng.randint(1, len(member_ids))):
            if (book_id, member_id) in seen_pairs or rng.random() < 0.35:
                continue
            seen_pairs.add((book_id, member_id))
            body = rng.choice(REVIEW_OPEN)
            if rng.random() < 0.5:
                body = f"{body} {rng.choice(REVIEW_CLOSE)}"
            db.execute("INSERT INTO reviews (book_id, member_id, rating, body, created_at) VALUES (?,?,?,?,?)",
                       (book_id, member_id, rng.choices((5, 4, 3), weights=(4, 4, 2))[0], body,
                        (TODAY - dt.timedelta(days=rng.randint(1, 500))).isoformat()))

    db.commit()
    n = lambda t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
    print(f"Seeded {path}:")
    print(f"  {n('locations')} locations, {n('members')} members, {n('books')} books, {n_copies} copies")
    print(f"  {n('loans')} loans, {n('reservations')} reservations, {n('reviews')} reviews")
    print("  demo login: eleanor@ashdown.example / bookshelf")
    db.close()


if __name__ == "__main__":
    main()
