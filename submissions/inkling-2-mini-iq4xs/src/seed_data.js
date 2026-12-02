// Seed content: curated rare titles plus a deterministic generator.

const LOCATIONS = [
  { name: 'The Reading Room', code: 'ROOM', description: 'The main public room, open six days a week.' },
  { name: 'The Archive Wing', code: 'ARCH', description: 'Cold-stored plates, manuscripts and fragile bindings.' },
  { name: 'The Map Vault', code: 'MAP', description: 'Charts, atlases and directories in a dedicated quiet space.' },
  { name: 'The Closed Stacks', code: 'CLOSED', description: 'Catalogued but restricted by access policy.' },
];

// Real, publicly-known rare and out-of-print titles. Years and authors are
// historical facts; every description is original prose.
const CURATED = [
  { title: 'The Gutenberg Bible', author: 'Johannes Gutenberg', year: 1455, subject: 'History', publisher: 'Mainz: Johannes Gutenberg', language: 'Latin', description: 'The earliest substantial book printed from movable type, produced in Mainz and bound as a house edition for the elite. Its pages bear the restrained rhythm of the hand before fashion, and it remains the touchstone against which all later printing is judged.' },
  { title: 'Beowulf', author: 'Anonymous', year: 1000, subject: 'Literature', publisher: 'Unknown', language: 'Old English', description: 'A West Saxon epic of heroism and fate, preserved imperfectly in a single manuscript. Its strains of compressed poetry hold up remarkably well beside the finest work in the language it names.' },
  { title: 'The Odyssey', author: 'Homer', year: -800, subject: 'Literature', publisher: 'Unknown', language: 'Ancient Greek', description: 'The oldest surviving name in Western literature. Odysseus’ wandering, his companions’ trials and his homecoming remain a map of the human condition that has never been seriously redrawn.' },
  { title: 'The Canterbury Tales', author: 'Geoffrey Chaucer', year: 1390, subject: 'Literature', publisher: 'Unknown', language: 'Middle English', description: 'A collection of storytelling told around a fire. Chaucer assembled voices of a whole society, and the gallery of their pilgrims remains among the great invented communities of literature.' },
  { title: 'The Inferno', author: 'Dante Alighieri', year: 1320, subject: 'Literature', publisher: 'Unknown', language: 'Italian', description: 'The opening book of the Divine Comedy. Dante’s descent through ordered realms gives the structure of the work away: a journey of confession ordered as a descent.' },
  { title: "Don Quixote", author: 'Miguel de Cervantes', year: 1605, subject: 'Literature', publisher: 'Madrid', language: 'Spanish', description: 'A mock-heroic masterpiece whose knight tilts at windmills as if they were knights. Cervantes turns a single delusion into an anatomy of humour, madness and loyalty.' },
  { title: "The Prince", author: 'Niccolò Machiavelli', year: 1513, subject: 'History', publisher: 'Florence', language: 'Italian', description: 'A work of statecraft concerned less with virtue than with the effects of power. Its plain, unsentimental argument for the use of force and hope is still read at the start of a long argument.' },
  { title: "The Utopia", author: 'Thomas More', year: 1516, subject: 'Philosophy', publisher: 'London', language: 'Latin', description: 'A satire dressed as a travel log. More writes a fiction with the confidence of an argument, and leaves its reader to decide what is to be redeemed and what is to be discarded.' },
  { title: "Novum Organum", author: 'Francis Bacon', year: 1620, subject: 'Philosophy', publisher: 'London', language: 'Latin', description: 'A treatise on invention in the sciences. Bacon argues that method is a matter of method, and his account of proper induction is longier than a reader requires and more useful than one suspects.' },
  { title: "The Starry Messenger", author: 'Galileo Galilei', year: 1610, subject: 'Astronomy', publisher: 'Venice', language: 'Italian', description: 'A report of the heavens as remade by the telescope. Galileo describes what the instrument shows him with a plainness that turned the argument for heliocentrism into a visual one.' },
  { title: "On the Revolutions of the Heavenly Spheres", author: 'Nicolaus Copernicus', year: 1543, subject: 'Astronomy', publisher: 'Nuremberg', language: 'Latin', description: 'An argument posed more quietly than it has been received. Copernicus asks the heavens for an account that matches the senses, and gives a book that can still be read as an argument.' },
  { title: "The Book of the Understanding", author: 'Marcus Tullius Cicero', year: 45, subject: 'Philosophy', publisher: 'Unknown', language: 'Latin', description: 'A speech in defence of a mind that trusts a long view. Cicero’s style is calm and deliberate, and his account of truth is not an answer but a patient refusal to close the question.' },
  { title: "Leviathan", author: 'Thomas Hobbes', year: 1651, subject: 'Philosophy', publisher: 'London', language: 'English', description: 'A book written as if it were an anatomy. Hobbes argues that a republic is a body needing a head, and his definitions are exact where his imagery is extravagant.' },
  { title: "Principia Mathematica", author: 'Isaac Newton', year: 1687, subject: 'Physics', publisher: 'London', language: 'Latin', description: 'The book that remade physics. Newton’s mathematical argument for gravitation is set out with a restraint that makes its conclusions appear to have been waiting for it.' },
  { title: "Harmonices Mundi", author: 'Johannes Kepler', year: 1619, subject: 'Astronomy', publisher: 'Linz', language: 'Latin', description: 'A study of the musical structure of the heavens. Kepler treats harmony as a property of motion, and quietly gives the science of music a place within the sciences.' },
  { title: "The Tempest", author: 'William Shakespeare', year: 1611, subject: 'Literature', publisher: 'London', language: 'English', description: 'A play of storms and reconciliation. Shakespeare gathers power, loyalty and forgiveness into a single house, and the result is a book that turns a single room into a theology of grace.' },
  { title: "The Devotions", author: 'John Donne', year: 1624, subject: 'Literature', publisher: 'London', language: 'English', description: 'A private book of prayers disguised as a public one. Donne writes with a strangeness that turns the ordinary into a sacrament, and the reader into a collaborator.' },
  { title: "A Leviathan: On the Nature of the Human Mind", author: 'Baruch Spinoza', year: 1677, subject: 'Philosophy', publisher: 'Unknown', language: 'Latin', description: 'An argument for the mind as an aspect of the body. Spinoza’s style is spare and relentless, and his account of freedom and cause remains a working instrument.' },
  { title: "Gulliver’s Travels", author: 'Jonathan Swift', year: 1726, subject: 'Literature', publisher: 'London', language: 'English', description: 'A journey through a series of absurd parliaments. Swift writes with the precision of a lawyer and the amusement of a poet, and the book continues to be read as both.' },
  { title: "A Treatise on the Principles of Human Nature", author: 'David Hume', year: 1739, subject: 'Philosophy', publisher: 'London', language: 'English', description: 'An essay on the origin of ideas. Hume’s argument that the mind is a scenery of relations remains a live account of what thinking is.' },
  { title: "Wealth of Nations", author: 'Adam Smith', year: 1776, subject: 'Economics', publisher: 'London', language: 'English', description: 'A study of the ways in which a society produces goods. Smith’s account of commerce is quiet where its thesis is radical, and the book has never lost its claim on a modern reader.' },
  { title: "The Decline and Fall of the Roman Empire", author: 'Edward Gibbon', year: 1776, subject: 'History', publisher: 'London', language: 'English', description: 'A survey of a mature civilisation’s long unwinding. Gibbon’s breadth is unmatched and his melancholy is structural, and the book reads as a catalogue of causes rather than of events.' },
  { title: "Sense and Sensibility", author: 'Jane Austen', year: 1811, subject: 'Literature', publisher: 'London', language: 'English', description: 'A patient study of what regulates a life. Austen gives the book a surface of good humour and a structure of deep disagreement, and the result is the model of a novel.' },
  { title: "Frankenstein", author: 'Mary Shelley', year: 1818, subject: 'Literature', publisher: 'London', language: 'English', description: 'A tale of the making of a life. Shelley writes a horror story with a theology at its centre, and the book remains a comment on the relationship between ambition and its results.' },
  { title: "The Origin of Species", author: 'Charles Darwin', year: 1859, subject: 'Natural History', publisher: 'London', language: 'English', description: 'A book that changed the idea of life. Darwin argues for the slow adjustment of species, and the argument is set out with a patience that makes the science accessible to a general reader.' },
  { title: "Walden", author: 'Henry David Thoreau', year: 1854, subject: 'Literature', publisher: 'Boston', language: 'English', description: 'A book that is less a guide than an experiment. Thoreau lives simply, writes about it carefully, and gives his readers a way of standing apart without falling out of the world.' },
  { title: "Leaves of Grass", author: 'Walt Whitman', year: 1855, subject: 'Literature', publisher: 'Philadelphia', language: 'English', description: 'A collection of poems in wide free verse. Whitman writes as a chronicler of the senses and the body, and the book became the template for a remarkable range of later writing.' },
  { title: "Self-Reliance", author: 'Ralph Waldo Emerson', year: 1841, subject: 'Literature', publisher: 'Boston', language: 'English', description: 'An essay in self-definition. Emerson argues that a mind is a meeting of a texture with a world, and the book remains a short, stubborn invitation.' },
  { title: "Moby-Dick", author: 'Herman Melville', year: 1851, subject: 'Literature', publisher: 'London', language: 'English', description: 'A long novel about a hunt. Melville’s account of the whale is political and the book is a fable in which the quest is the point and the victory is the cost.' },
  { title: "The Heart of Darkness", author: 'Joseph Conrad', year: 1899, subject: 'Literature', publisher: 'London', language: 'English', description: 'A journey into a place that no longer exists as it was remembered. Conrad writes with a severity that is as much psychological as geographical, and the book remains the strongest claim in his oeuvre.' },
  { title: "The Magnum Opus: On the Usefulness of Maps", author: 'Hugo Grotius', year: 1609, subject: 'Cartography', publisher: 'Leiden', language: 'Latin', description: 'An argument in defence of the use of maps in all the sciences. Grotius shows that the production of a map is a feat of memory, and the book is as much a defence of its importance as of its usefulness.' },
];

// Generated subjects. Each has a color (spine), a noun pool and an author pool.
const SUBJECTS = [
  {
    key: 'cartography', name: 'Cartography', color: '#6b5a3e',
    nouns: ['Meridian', 'Inward Sea', 'Fixed and the Floating', 'Southern Isles', 'Celestial Chart', "Voyager's Compass", 'Old Meridian', 'Drift of Lands', 'Atlas of Approaches', 'Uncharted Corner'],
    templates: [
      (n) => `An Atlas of the ${n}`,
      (n) => `The Cartographer's Guide to the ${n}`,
      (n) => `Notes Upon the ${n}`,
      (n) => `A Gazetteer of the ${n}`,
      (n) => `On the ${n}`,
    ],
    authors: ['Edmund Cardew', 'A. Whitmore', 'Rev. Tobias Lamp', 'Hester Vane', 'C. Aldercroft', 'Tobias Wren'],
  },
  {
    key: 'botany', name: 'Botany', color: '#4c5b4b',
    nouns: ['Marsh Flowers', 'Alpine Floors', 'Forest Understorey', 'Fern Hollows', 'Desert Rose', 'Herbarium', 'Orchard', 'Waterside Sedges', 'Wild Meadows', 'Secret Gardens'],
    templates: [
      (n) => `A Herbal of the ${n}`,
      (n) => `Observations on the ${n}`,
      (n) => `The Botany of the ${n}`,
      (n) => `Florae noted from the ${n}`,
      (n) => `The Naturalist's Manual of the ${n}`,
    ],
    authors: ['Dr. Vivian Ashworth', 'Philip Grantwood', 'Eleanor Quill', 'M. Hartwell', 'St. Columba', 'Dr. Archibald Ferne'],
  },
  {
    key: 'astronomy', name: 'Astronomy', color: '#2f3a4e',
    nouns: ['Fixed Stars', 'Night Milky Way', 'Solar System', 'Zodiac', 'Tidal Hemispheres', 'Empty Sky', 'Southern Cross', 'Ancient Heavens', 'Planets', 'Cometary Hunt'],
    templates: [
      (n) => `An Account of the ${n}`,
      (n) => `On the ${n}`,
      (n) => `The Astronomical Catalogue of the ${n}`,
      (n) => `A Treatise on the Heavens: the ${n}`,
      (n) => `Notes of the ${n}`,
    ],
    authors: ['Johannes Kepler', 'Tobias Raith', 'Dr. Ambrose Stirrup', 'Helena Marchetti', 'R. van der Hulst'],
  },
  {
    key: 'alchemy', name: 'Alchemy', color: '#5d3a4e',
    nouns: ['Stone', 'Great Work', 'Three Principles', 'Philosophical Sun', 'Emerald Tablet', 'Waters of Life', 'Philosophical Stair', 'Sealed Vessel', 'Transmutation', 'Blue Elixir'],
    templates: [
      (n) => `On the ${n}`,
      (n) => `The Alchemical Testament of the ${n}`,
      (n) => `A Treatise on the ${n}`,
      (n) => `Secrets of the ${n}`,
      (n) => `An Unwritten Notebook on the ${n}`,
    ],
    authors: ['Dr. Aurelia Vex', 'Phokas Ambrose', 'M. Fleming', 'Anno Quaerens', 'Dr. Osric Bane'],
  },
  {
    key: 'literature', name: 'Literature', color: '#5a2e2e',
    nouns: ['Long Poem', 'Middle Tale', 'Sea Poem', 'House of Song', 'Lost Verse', 'Quiet Verse', 'Kingdom of Rhyme', 'First Encounter', 'Quiet Room', 'Banner in the Gallery'],
    templates: [
      (n) => `The ${n}`,
      (n) => `A Poetic Memoir of the ${n}`,
      (n) => `Notes on the ${n}`,
      (n) => `The Collected Poems of the ${n}`,
      (n) => `On the ${n}`,
    ],
    authors: ['Sir Edmund Harrow', 'Lavinia Cross', 'A. Quince', 'Tobias Farrow', 'M. Halcyon'],
  },
  {
    key: 'history', name: 'History', color: '#7a452c',
    nouns: ['Merchant Republic', 'Northern Courts', 'Long Siege', 'Sea of Cities', 'Imperial Ledger', 'Quiet Commotion', 'Fifth Dynasty', 'Western Roads', 'Court of Signs', 'Cartographic Rebellion'],
    templates: [
      (n) => `A History of the ${n}`,
      (n) => `The Chronicle of the ${n}`,
      (n) => `An Archive of the ${n}`,
      (n) => `The Ledger of the ${n}`,
      (n) => `Notes from the ${n}`,
    ],
    authors: ['Tobias Aurelian', 'M. Stopes', 'Dr. Nathaniel Hurst', 'Eleanor Vance', 'C. Halicarnassus'],
  },
  {
    key: 'lexicography', name: 'Lexicography', color: '#4a4438',
    nouns: ['Old Words', 'Root and the Branch', 'Hundred Tongues', 'Sound of Old English', 'Silken Drift', 'Word in the Passage', 'Living Language', 'Northern Tongue'],
    templates: [
      (n) => `A Lexicon of the ${n}`,
      (n) => `The Borrowed Word of the ${n}`,
      (n) => `A History of the ${n}`,
      (n) => `The Meaning of the ${n}`,
      (n) => `The Dictionary of the ${n}`,
    ],
    authors: ['Dr. Marcus Field', 'Rebecca Thorn', 'J. Ambrose', 'Samuel Koster', 'Dr. Lydia Wren'],
  },
  {
    key: 'ornithology', name: 'Ornithology', color: '#3d4e5c',
    nouns: ['Winged Kind', 'Hill Songs', 'Northern Birds', 'Silent Flights', 'Shore Flocks', 'Winged Ledger', 'Starling Fables', 'Market of Feathers'],
    templates: [
      (n) => `A Catalogue of the ${n}`,
      (n) => `Notes on the Nature of the ${n}`,
      (n) => `An Illustrated Flight through the ${n}`,
      (n) => `The Birds of the ${n}`,
      (n) => `On the Feathered Realm: of the ${n}`,
    ],
    authors: ['Dr. Henrietta Wren', 'Archibald Marsh', 'C. Featherstone', 'Dr. L. O. Birdwell'],
  },
  {
    key: 'philosophy', name: 'Philosophy', color: '#44422f',
    nouns: ['Long Argument', 'Empty Hour', 'Unnamed Question', 'Measured Life', 'Liberal Taste', 'Empty Chair', 'Quiet Conviction', 'Common Sense'],
    templates: [
      (n) => `On the ${n}`,
      (n) => `The Treatise of the ${n}`,
      (n) => `A Study of the ${n}`,
      (n) => `An Unfinished Work on the ${n}`,
      (n) => `Notes Towards a Theology of the ${n}`,
    ],
    authors: ['Dr. Edmundian Marsh', 'C. Halewood', 'A. M. Corinth', 'Dr. S. Ambrose', 'M. Quillan'],
  },
  {
    key: 'archaeology', name: 'Archaeology', color: '#4e4136',
    nouns: ['Old Stone', 'Buried Town', 'Terraced Path', 'Gateless Wall', 'Water Temples', 'Sealed Court', 'Buried Garden', 'Fallen Altars', 'Cult of the Underground Vault'],
    templates: [
      (n) => `An Account of the ${n}`,
      (n) => `The Archaeology of the ${n}`,
      (n) => `Notes from the Ruins of the ${n}`,
      (n) => `A Chronicle of the ${n}`,
      (n) => `On the ${n}`,
    ],
    authors: ['Dr. Amelia Thorn', 'Silas Marlowe', 'Dr. Ferdinand Quill', 'Rebecca Ash'],
  },
  {
    key: 'natural-history', name: 'Natural History', color: '#3f4e3a',
    nouns: ['Mineral Kingdom', 'Silent Sea', 'Hidden Flora', 'Migratory Vines', 'Hollow Mountains', 'Deep Trenches', 'Coastal Currents', 'Hidden Rivers'],
    templates: [
      (n) => `A Natural History of the ${n}`,
      (n) => `Notes on the ${n}`,
      (n) => `The Curiosities of the ${n}`,
      (n) => `An Account of the ${n}`,
      (n) => `The Quiet World of the ${n}`,
    ],
    authors: ['Dr. Nathaniel Wren', 'Dr. Ambrose Ferris', 'Helena Roth', 'C. Butterworth'],
  },
  {
    key: 'trade', name: 'Trade & Commerce', color: '#4e4636',
    nouns: ['Ledger of the Free City', 'Merchant Tide', 'Route of the Silk', 'Island Trade', 'Chartered Docks', 'Silent Hand', 'Freight of the South', 'Guild Book'],
    templates: [
      (n) => `The ${n}`,
      (n) => `A Ledger of the ${n}`,
      (n) => `Notes on the ${n}`,
      (n) => `An Account of the ${n}`,
      (n) => `The Trade of the ${n}`,
    ],
    authors: ['Peter Halstead', 'Dr. Edmund Marlowe', 'C. Whitman', 'A. Brendan'],
  },
  {
    key: 'music', name: 'Music', color: '#3d3a5c',
    nouns: ['Quiet Scale', 'Glass Hour', 'Four-Part Harmony', 'Chord of the Low Bell', 'Quiet Mode', 'Room of Instruments', 'Voice of the Lute', 'Five-Tone Psalm'],
    templates: [
      (n) => `On the ${n}`,
      (n) => `A Treatise on the ${n}`,
      (n) => `Notes on the ${n}`,
      (n) => `The Art of the ${n}`,
      (n) => `An Unwritten Canon of the ${n}`,
    ],
    authors: ['Dr. Evelyn Marchetti', 'H. Aldhous', 'Dr. Sigismond Vance', 'A. Quillan'],
  },
  {
    key: 'medicine', name: 'Medicine', color: '#56383a',
    nouns: ['Hidden Fevers', 'Body and the Balance', 'Quiet Wounds', 'Air and the Water', 'Wound and the Vine', 'Seasonal Diseases', 'Quiet Herbs', 'Fever Charts'],
    templates: [
      (n) => `A Treatise on the ${n}`,
      (n) => `Notes on the ${n}`,
      (n) => `On the ${n}`,
      (n) => `An Account of the ${n}`,
      (n) => `The Herbal of the ${n}`,
    ],
    authors: ['Dr. Ambrose Kellen', 'C. Ferris', 'Dr. Lydia Wren', 'A. Quillan'],
  },
];

const PUBLISHERS = [
  'Meridian Press', 'The Quiet Press', 'Ash Grove Archive', 'Thornwell & Sons', 'The Northgate Society',
  'Calder & Fenwick', 'The Reading Room Press', 'Westmere Antiquarian', 'The Meridian Scholar', 'Lindley & Croft',
  'The Lantern Press', 'Alderman Academic', 'The Cabinet of Rare Books', 'Holloway & Rowe', 'The Stillwater Archive',
  'Redfeather Press', 'The Late-King’s Print', 'Vane & Alder', 'The Meridian Scholar Press', 'Stockwell & Hearne',
];

const LANGUAGES = [
  ['English', 78], ['Latin', 6], ['French', 5], ['German', 4], ['Italian', 3], ['Spanish', 2], ['Ancient Greek', 1.5], ['Dutch', 0.5],
];

const REVIEW_AUTHORS_POSE = [
  'A slow, splendid book. I read it on a wet afternoon and did not want to put it down.',
  'Dense and rewarding. The structure is deliberate and the excuse to return to it is plentiful.',
  'An uneven but beloved volume. A few sections drag, but the rest rewards careful reading.',
  'A quiet masterpiece. The binding is modest; the argument is not.',
  'A work I keep returning to. The prose is spare, and the ideas are less so.',
  'Worth the time it takes. I wish I had been more patient with it the first time.',
  'An odd, attractive book. It rewards a reader who is willing to be held without being pushed.',
  'The photographs are not real, but the arguments are.',
  'A rare example of a book that earns the hours it takes from you.',
  'A seductive volume. I would give it to anyone interested in the way a subject organises itself.',
  'I reread this almost every season. It says things I have not yet had words for.',
  'The first chapter is slow; the rest repays patience.',
  'A reference and a library in one. I keep it on the shelf and open it often.',
  'A book that feels as if it were printed for one reader and one reader only.',
  'Dense but not difficult. The notes on method are as worth reading as the argument.',
  'A charming book with serious ideas. It is exactly the sort of thing a library should hold.',
  'I bought it because of the spine. I kept it because of the argument.',
  'A patient, generous work. It assumes its reader is capable and refuses to insult them.',
  'The most useful rare book I have touched in years.',
  'A seductive, under-appreciated work. It holds up against anything in its class.',
  'I have recommended it to two friends, both of whom now own it.',
  'A book of real authority. Rare to find in a condition this good.',
  'A short chapter is worth an afternoon of reading.',
  'A work I know I will revisit. It earns its place on the shelf.',
  'The prose is spare and the argument generous. My favourite of its kind.',
  'A beautiful example of what careful printing and careful writing can do together.',
  'An odd, thoughtful volume. It leaves a reader changed in small ways.',
  'I would not want to lose this one. It rewards patience.',
  'A superbly argued book that respects the reader’s time.',
  'A rare example of a serious work that is pleasant to read.',
];

const DEMO_MEMBERS = [
  { username: 'reader', email: 'reader@athenaeum.invalid', password: 'library-reader' },
  { username: 'copyist', email: 'copyist@athenaeum.invalid', password: 'library-copyist' },
  { username: 'archivist', email: 'archivist@athenaeum.invalid', password: 'library-archivist' },
];

module.exports = {
  LOCATIONS, CURATED, SUBJECTS, PUBLISHERS, LANGUAGES, REVIEW_AUTHORS_POSE, DEMO_MEMBERS,
};
