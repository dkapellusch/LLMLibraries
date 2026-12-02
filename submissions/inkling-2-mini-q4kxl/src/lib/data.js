// Deterministic rare-book catalog generator.
// Pure functions + data tables; the seed script does the database inserts.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length)];
}

export function intInRange(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

export function makeISBN(rand) {
  let core = '978';
  for (let i = 0; i < 9; i++) core += String(Math.floor(rand() * 10));
  const digits = core.split('').map(Number);
  const sum = digits.reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 1 : 3), 0);
  const check = (10 - (sum % 10)) % 10;
  return core + check;
}

export const SUBJECT_LIST = [
  {
    name: 'Astronomy',
    tagline: 'Charts, observations, and the mechanics of the heavens.',
    adjectives: ['Celestial', 'Stellar', 'Magnetic', 'Lunar', 'Invisible', 'Radiant', 'Silent', 'Perpetual', 'Inward', 'Far-flung'],
    nouns: ['Orbit', 'Meridian', 'Firmament', 'Zenith', 'Almanac', 'Constellation', 'Ephemeris', 'Observatory', 'Horizon', 'Catalogue'],
    places: ['Meridian', 'Arcturus', 'Novalis', 'Zenith Station', 'Heliopolis'],
    flavor: [
      'An atlas of the hidden heavens, drawn with painstaking care over many patient sessions.',
      'A study of the far sky and the maps made to follow it, printed in a small run.',
      'Observations made by instruments long since retired, preserved in hand-set type.',
    ],
  },
  {
    name: 'Botanical',
    tagline: 'Herbs, specimens, and the geometry of growth.',
    adjectives: ['Verdant', 'Penumbral', 'Floral', 'Wild', 'Hidden', 'Exalted', 'Fruitful', 'Loam-born', 'Ivory', 'Meridied'],
    nouns: ['Herbarium', 'Flora', 'Garden', 'Apothecary', 'Inventory', 'Catalog', 'Hortus', 'Specimen Book', 'Bed of Flowers', 'Tundra'],
    places: ['Aldergrove', 'Thistle Down', 'Kew', 'Arcady', 'Falkenfern'],
    flavor: [
      'A herbal of collected pressed specimens and their Latin names, margins filled with frosted sketches.',
      'Notes on the growth of rare and useful plants, gathered over years of patient observation.',
      'An index of the plant kingdom in hand-engraved plates, annotated by its original readers.',
    ],
  },
  {
    name: 'Cartography',
    tagline: 'Maps, voyages, and the knowledge of far shores.',
    adjectives: ['Azurine', 'Indefatigable', 'Hemispheric', 'Southland', 'Great', 'Westerly', 'Magnetic', 'Peripheral', 'Cartographic', 'Outward'],
    nouns: ['Atlas', 'Chart', 'Survey', 'Geography', 'Voyage', 'Discovery', 'Chart-Book', 'Itinerary', 'Meridian', 'Leger des Routes'],
    places: ['Lisbon', 'Venice', 'Avalon', 'Meridian', 'The Isles'],
    flavor: [
      'A study of the world as it was mapped, with their errors and the conversations they inspired.',
      'A survey of distant coastlines, set down in the order the charts were drawn.',
      'A chart-book of regions that were half-known at the time, and half a dream.',
    ],
  },
  {
    name: 'Poetry',
    tagline: 'Fine leaves, rhymes, and the art of the line.',
    adjectives: ['Sonnet', 'Marionette', 'Autumnal', 'Quiet', 'Hallowed', 'Mellifluous', 'Lyrical', 'Bordered', 'Violet', 'Hidden'],
    nouns: ['Song', 'Elegy', 'Composition', 'Verse', 'Ballad', 'Cantata', 'Ode', 'Lament', 'Idyll', 'Lyric'],
    places: ['Ainsley', 'The Vale', 'Tolliver', 'Hawthorn', 'Marrow'],
    flavor: [
      'A volume of verse in small, careful type — the kind of book that rewards slow reading.',
      'A gathering of poems written at the edge of the ordinary, for one reader and the archive.',
      'A set of verses on the theme of distance, the seasons, or the small mechanics of longing.',
    ],
  },
  {
    name: 'History & Antiquities',
    tagline: 'Chronicles, fragments, and the long record.',
    adjectives: ['Ancient', 'Eroded', 'Hidden', 'Forgotten', 'Oracular', 'Monumental', 'Cuneiform', 'Septarch', 'Salt-scarred', 'Doked'],
    nouns: ['Chronicle', 'Annals', 'History', 'Epitaph', 'Codex', 'Fragment', 'Testimony', 'Monument', 'Sequence', 'Memoir'],
    places: ['Knossos', 'Acheron', 'The Delta', 'Corinth', 'Palatine'],
    flavor: [
      'A chronicle of forgotten institutions and the people who quietly kept them alive.',
      'A set of records from a period when empires were more a matter of memory than of maps.',
      'A study of an era through its monuments, inscriptions, and the lives around them.',
    ],
  },
  {
    name: 'Natural History',
    tagline: 'Specimens, notes, and the order of living things.',
    adjectives: ['Osseous', 'Rapturous', 'Saturated', 'Cave-bound', 'Wild', 'Luminous', 'Equatic', 'Ink-grey', 'Perilous', 'Spinty'],
    nouns: ['Bestiary', 'Catalogue', 'Fauna', 'Flora', 'Compendium', 'Naturalis', 'Symposium', 'Guide', 'Field Book', 'Atlas'],
    places: ['Asteria', 'The Brush', 'Vermilion Flats', 'Omber', 'The Marsh'],
    flavor: [
      'A field book of the natural world, with pressed specimens and field notes in the margin.',
      'An illustrated account of species, their migrations, and the societies that observed them.',
      'A naturalist survey of particular habitats, written in the age when the wilderness was fully known.',
    ],
  },
  {
    name: 'Philosophy',
    tagline: 'Essays, meditations, and the art of stillness.',
    adjectives: ['Stoic', 'Quiet', 'Unspoken', 'Peripatetic', 'Disciplined', 'Hallowed', 'Reflective', 'Transcendent', 'Private', 'Study'],
    nouns: ['Essay', 'Meditations', 'Inquiry', 'Symposium', 'Dialogue', 'Observation', 'Study', 'Discourse', 'Thesis', 'Passage'],
    places: ['Academy', 'The Cloister', 'Athens', 'The Vale', 'Eudemon'],
    flavor: [
      'A collection of essays on character, judgment, and the discipline of useful skepticism.',
      'An inquiry into the things that can be known — and the kind of life that knowledge permits.',
      'A meditation on the nature of action, written in the margin of an unfinished treatise.',
    ],
  },
  {
    name: 'Maritime',
    tagline: 'Voyages, pilots, and the study of the sea.',
    adjectives: ['Salty', 'Foreshortened', 'Cold', 'Eastern', 'Indefatigable', 'Northbound', 'Gale-caught', 'Outrigger', 'Polar', 'Clear'],
    nouns: ['Voyage', 'Pilot', 'Odyssey', 'Survey', 'Chart', 'Sails', 'Appendix', 'Expedition', 'Letter', 'Logbook'],
    places: ['The Isles', 'Egeo', 'Windward', 'Meridian', 'The Shoals'],
    flavor: [
      'A logbook of crossings and observations, written by hand between ports.',
      'A pilot for the northern passages, with notes on winds, tides, and weather.',
      'A maritime expedition account in the style of the seventeenth-century memoir, with exacting observations.',
    ],
  },
];

export const LOCATION_DEFS = [
  { name: 'Main Reading Room', address: '12 Harrow Lane, Aldergrove', description: 'The principal room of the collection — oak shelving, reading tables, and the daily register.' },
  { name: 'Archive Annex', address: '4 Foundry Row, Aldergrove', description: 'Where the brittle, illuminated, and first-edition holdings rest.' },
  { name: 'Harbor Court', address: '1 Estuary Quay, Port Lune', description: 'A small, weather-proof room for the maritime collection and pilotage books.' },
  { name: 'Conservation Lab', address: '19 Loamgate, Aldergrove', description: 'Reading is by appointment. The conservationists keep the collection in good order here.' },
  { name: 'The Cloister', address: 'Meridian Hall, Old Town', description: 'Quiet, north-facing reading rooms above the courthouse, for slow work and long mornings.' },
];

export const MEMBER_DEFS = [
  { username: 'a.merritt', display_name: 'A. Merritt', email: 'a.merritt@athenaeum.example', password: 'demo1234', bio: 'Cartographer, and the collection’s steadiest reader.' },
  { username: 'e.marlowe', display_name: 'E. Marlowe', email: 'e.marlowe@athenaeum.example', password: 'demo1234', bio: 'A reader of marginalia.' },
  { username: 'c.wyburd', display_name: 'C. Wyburd', email: 'c.wyburd@athenaeum.example', password: 'demo1234', bio: 'Herbarium keeper.' },
  { username: 'j.hale', display_name: 'J. Hale', email: 'j.hale@athenaeum.example', password: 'demo1234', bio: 'Retired surveyor.' },
  { username: 'r.holloway', display_name: 'R. Holloway', email: 'r.holloway@athenaeum.example', password: 'demo1234', bio: 'Poetry, slowly.' },
  { username: 'm.obiashvili', display_name: 'M. Obiashvili', email: 'm.obiashvili@athenaeum.example', password: 'demo1234', bio: 'A naturalist since childhood.' },
  { username: 't.ferreira', display_name: 'T. Ferreira', email: 't.ferreira@athenaeum.example', password: 'demo1234', bio: 'Cartographer, first-edition hunter.' },
  { username: 'h.kessler', display_name: 'H. Kessler', email: 'h.kessler@athenaeum.example', password: 'demo1234', bio: 'Inquisitor of the astronomical holdings.' },
  { username: 'n.winterbourne', display_name: 'N. Winterbourne', email: 'n.winterbourne@athenaeum.example', password: 'demo1234', bio: 'Keeper of the Maritime shelf.' },
  { username: 's.almeida', display_name: 'S. Almeida', email: 's.almeida@athenaeum.example', password: 'demo1234', bio: 'A reader of the old chronicles.' },
  { username: 'l.kreutzer', display_name: 'L. Kreutzer', email: 'l.kreutzer@athenaeum.example', password: 'demo1234', bio: 'Observer of things that grow.' },
  { username: 'b.quarry', display_name: 'B. Quarry', email: 'b.quarry@athenaeum.example', password: 'demo1234', bio: 'Retired librarian.' },
];

const SURNAMES = [
  'Ainsworth', 'Bellanger', 'Cavanaugh', 'Drosselmeier', 'Ellery', 'Fairbanks', 'Grimaldi', 'Halloway',
  'Iversen', 'Kestrel', 'Larkfield', 'Marin', 'Nethercombe', 'Ostrander', 'Pemberton', 'Quill',
  'Rowe', 'Sable', 'Thornbury', 'Udall', 'Vane', 'Whitfield', 'Yarrow', 'Zelter', 'Aldermere',
  'Brae', 'Calloway', 'Dresden', 'Fox', 'Gilchrist', 'Hesk', 'Inkwell',
  'Juniper', 'Keel', 'Lovelace', 'Marwick', 'Nightingale', 'Orison', 'Ravish',
  'Scribe', 'Tallow', 'Usher', 'Wren', 'Yeoman', 'Alderman', 'Blackwood', 'Crane',
  'Dove', 'Elmfield', 'Fingall', 'Gramercy', 'Hale', 'Kendall',
  'Linden', 'Marlow', 'Osgood', 'Peake', 'Reid', 'Sotheby',
  'Tane', 'Undine', 'Vale', 'Walcott', 'Yates', 'Zephyr',
];

const TITLE_PREFIXES = ['', '', '', '', '', '', '', '', 'Dr. ', 'Rev. ', 'Mr. ', 'Capt. ', 'Baroness ', 'Lady ', 'Sir '];

const PUBLISHERS = [
  'By the author', 'Alden & Company', 'The Meridian Press', 'Harrow Lane Press',
  'The Collector’s Press', 'Dutton & Vane', 'The Admiralty Press', 'Saunders & Whitaker',
  'The Folio Society', 'Quill & Chenevix', 'The Aldergrove Edition', 'Parker & Rhoades',
  'The Cabinet Press', 'Longshore & Fenner',
];

const EDITION_NOTES = [
  'First edition', 'First edition, second issue', 'Limited edition', 'Rare edition',
  'Fine press', 'Edition of the collector', 'Second edition, annotated', 'Revised edition',
  'Commemorative edition', 'Signed edition',
];

const CONDITION_NOTES = [
  'Bound in cloth; gilt spine wears gently.',
  'Paper has the patina of age; a few fox marks.',
  'Hand-colored plates; binding tight.',
  'Margins annotated in pencil; cover restored.',
  'Embossed binding; worn at the corners.',
  'Leather spine; pages show the blush of many readers.',
  'Folded leaves show faint creases; overall sound.',
  'Fine press; boards clean; hand-signed title page.',
  'Binder’s label on the back board; no wear to the edges.',
  'Tight binding; small tears at the fore-edge, repaired.',
];

export const REVIEW_COMMENTS = [
  'The binding alone is worth the visit.',
  'Beautifully catalogued; the plates are exquisite.',
  'A rare volume of its kind — I was not disappointed.',
  'The margins carry the story of its readers.',
  'Printed in type worth slowing down for.',
  'A quiet, weighty read.',
  'Exactly the kind of book I wanted.',
  'The condition is better than I expected.',
  'A little terse, but the ideas are strong.',
  'Read it twice. Each time it offers something new.',
  'The plates are a dream.',
  'A difficult, but rewarding, volume.',
  'Fits neatly on the shelf next to its companions.',
  'I have circled a paragraph I keep returning to.',
  'A book that understands what a book is for.',
  'The provenance is a treasure of its own.',
  'A seldom-found copy, carefully kept.',
  'Rare both in circulation and in quiet confidence.',
  'Not a book you rush.',
  'One of the few volumes that feel made for our collection.',
];

function titlePages(rand, subject) {
  const pool = [];
  for (let i = 0; i < 220; i++) {
    const a = pick(rand, subject.adjectives);
    const n = pick(rand, subject.nouns);
    const p = pick(rand, subject.places);
    const pattern = Math.floor(rand() * 9);
    switch (pattern) {
      case 0: pool.push(`The ${a} ${n}`); break;
      case 1: pool.push(`${a} ${n} of ${p}`); break;
      case 2: pool.push(`A ${a} ${n}`); break;
      case 3: pool.push(`${p} ${n}`); break;
      case 4: pool.push(`The ${n} of ${p}`); break;
      case 5: pool.push(`On the ${a} ${n}`); break;
      case 6: pool.push(`The ${p} ${n}`); break;
      case 7: pool.push(`${a} ${p}: A ${n}`); break;
      case 8: pool.push(`${p}: The ${n}`); break;
      default: pool.push(`The ${a} ${n}`); break;
    }
  }
  return pool;
}

export function generateCatalog(rand, { targetBooks = 5200 } = {}) {
  const books = [];
  const usedTitles = new Set();
  let attempts = 0;
  while (books.length < targetBooks && attempts < targetBooks * 60) {
    attempts++;
    const subject = pick(rand, SUBJECT_LIST);
    const pool = titlePages(rand, subject);
    const title = pick(rand, pool);
    if (usedTitles.has(title)) continue;
    usedTitles.add(title);
    const initial = String.fromCharCode(65 + Math.floor(rand() * 26));
    const surname = pick(rand, SURNAMES);
    const prefix = pick(rand, TITLE_PREFIXES);
    const author = `${prefix}${initial}. ${surname}`;
    const year = intInRange(rand, 1750, 1929);
    const pages = intInRange(rand, 40, 1150);
    const edition = pick(rand, EDITION_NOTES);
    const condition = pick(rand, CONDITION_NOTES);
    const flavor = pick(rand, subject.flavor);
    const provenance = pick(rand, [
      'Held in the collection since {year}.',
      'Added to the collection in {year} by private purchase.',
      'A gift to the society in {year}.',
      'Inherited within the family; given to the collection in {year}.',
      'Purchased at a private auction in {year}.',
    ]);
    const description = `${flavor} ${condition} ${provenance.replace('{year}', String(year + intInRange(rand, 5, 85)))}`;
    books.push({
      title,
      author,
      year,
      subject: subject.name,
      publisher: pick(rand, PUBLISHERS),
      pages,
      edition,
      condition_note: condition,
      description,
      isbn: makeISBN(rand),
    });
  }
  return books;
}

export function buildCopies(rand, books, locations) {
  // Returns an array of { book_id, location_id, barcode }. Barcodes are
  // sequential so the collection reads as a single, maintained archive.
  const copies = [];
  let barcode = 1;
  for (const book of books) {
    const copiesPerBook = 1 + (rand() < 0.5 ? 1 : 0) + (rand() < 0.16 ? 1 : 0);
    const chosen = new Set();
    for (let c = 0; c < copiesPerBook; c++) {
      let loc = pick(rand, locations);
      let guard = 0;
      while (chosen.has(loc.id) && guard < 12) {
        loc = pick(rand, locations);
        guard++;
      }
      chosen.add(loc.id);
      copies.push({
        book_id: book.id,
        location_id: loc.id,
        barcode: `ATHW-${String(barcode++).padStart(6, '0')}`,
      });
    }
  }
  return copies;
}
