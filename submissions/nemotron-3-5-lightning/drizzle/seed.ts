import Database from 'better-sqlite3'
import * as schema from './schema'
import { faker } from '@faker-js/faker'

faker.locale = 'en_US'

const genresList = [
  'Fiction', 'Non-Fiction', 'Science Fiction', 'Fantasy', 'Mystery',
  'Thriller', 'Romance', 'Historical Fiction', 'Biography', 'History',
  'Philosophy', 'Science', 'Poetry', 'Children', 'Young Adult',
  'Graphic Novels', 'Horror', 'Self-Help', 'Travel', 'Cookbooks'
]

const authorsList = [
  'J.R.R. Tolkien', 'Agatha Christie', 'Ernest Hemingway', 'F. Scott Fitzgerald',
  'George Orwell', 'Aldous Huxley', 'Jane Austen', 'Charles Dickens',
  'Mark Twain', 'Virginia Woolf', 'James Joyce', 'Herman Melville',
  'Franz Kafka', 'Gabriel Garcia Marquez', 'Umberto Eco', 'Italo Calvino',
  'Haruki Murakami', 'Saul Bellow', 'John Updike', 'Philip Roth',
  'Toni Morrison', 'Milan Kundera', 'Orhan Pamuk', 'Isabel Allende',
  'Salman Rushdie', 'V.S. Naipunk', 'J.M. Coetzee', 'Derek Walcott',
  'Seamus Heaney', 'Ted Hughes', 'Sylvia Plath', 'Anne Sexton',
  'Robert Frost', 'Maya Angelou', 'W.B. Yeats', 'T.S. Eliot',
  'Ezra Pound', 'William Carlos Williams', 'Langston Hughes',
  'Gunter Grass', 'Boris Pasternak', 'Boris Akunin', 'Ludmila Ulitskaya',
  'Victor Hugo', 'Alexandre Dumas', 'Honore de Balzac', 'Gustave Flaubert',
  'Leo Tolstoy', 'Fyodor Dostoevsky', 'Ivan Turgenev', 'Anton Chekhov',
  'Mikhail Bulgakov', 'Bertolt Brecht', 'Friedrich Nietzsche', 'Arthur Schopenhauer',
  'Immanuel Kant', 'Georg Wilhelm Friedrich Hegel', 'Jean-Paul Sartre',
  'Albert Camus', 'Simone de Beauvoir', 'Karl Marx', 'Friedrich Engels',
]

const rareBookTitles = [
  { title: 'The Great Gatsby', author: 'F. Scott Fitzgerald', year: 1925, genre: 'Fiction' },
  { title: '1984', author: 'George Orwell', year: 1949, genre: 'Science Fiction' },
  { title: 'Brave New World', author: 'Aldous Huxley', year: 1932, genre: 'Science Fiction' },
  { title: 'The Catcher in the Rye', author: 'J.D. Salinger', year: 1951, genre: 'Fiction' },
  { title: 'To Kill a Mockingbird', author: 'Harper Lee', year: 1960, genre: 'Fiction' },
  { title: 'Pride and Prejudice', author: 'Jane Austen', year: 1813, genre: 'Fiction' },
  { title: 'Moby Dick', author: 'Herman Melville', year: 1851, genre: 'Fiction' },
  { title: 'Don Quixote', author: 'Miguel de Cervantes', year: 1605, genre: 'Fiction' },
  { title: 'One Hundred Years of Solitude', author: 'Gabriel Garcia Marquez', year: 1967, genre: 'Fiction' },
  { title: 'The Odyssey', author: 'Homer', year: -800, genre: 'Fiction' },
  { title: 'The Divine Comedy', author: 'Dante Alighieri', year: 1320, genre: 'Fiction' },
  { title: 'Canterbury Tales', author: 'Geoffrey Chaucer', year: 1400, genre: 'Fiction' },
  { title: 'Leviathan', author: 'Thomas Hobbes', year: 1651, genre: 'Non-Fiction' },
  { title: 'The Wealth of Nations', author: 'Adam Smith', year: 1776, genre: 'Non-Fiction' },
  { title: 'Critique of Pure Reason', author: 'Immanuel Kant', year: 1781, genre: 'Philosophy' },
  { title: 'Thus Spoke Zarathustra', author: 'Friedrich Nietzsche', year: 1885, genre: 'Philosophy' },
  { title: 'The Rights of Man', author: 'Thomas Paine', year: 1791, genre: 'Non-Fiction' },
  { title: 'Common Sense', author: 'Thomas Paine', year: 1776, genre: 'Non-Fiction' },
  { title: 'The Interpretation of Dreams', author: 'Sigmund Freud', year: 1900, genre: 'Non-Fiction' },
  { title: 'Thus Spake Zarathustra', author: 'Friedrich Nietzsche', year: 1885, genre: 'Philosophy' },
]

const db = new Database('./library.db')

// Insert genres with OR IGNORE for duplicates
const genreStmt = db.prepare('INSERT OR IGNORE INTO genres (name, description) VALUES (?, ?)')
for (let i = 0; i < genresList.length; i++) {
  genreStmt.run(genresList[i], faker.lorem.sentence())
}
console.log(`Inserted genres`)

// Get genre IDs
const genres = db.prepare('SELECT id, name FROM genres').all() as any[]

// Insert 5200 books
const bookStmt = db.prepare('INSERT INTO books (title, author, isbn, publicationYear, publisher, description, averageRating, totalRatings) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')

const bookGenreStmt = db.prepare('INSERT INTO bookGenres (bookId, genreId) VALUES (?, ?)')

for (let i = 0; i < 5200; i++) {
  const genreIndex = i % genres.length
  const authorIndex = i % authorsList.length
  const titleInfo = rareBookTitles[i % rareBookTitles.length]

  const isbn = faker.string.numeric(13)
  const year = faker.number.int({ min: 1500, max: 2024 })
  const description = faker.lorem.sentences(3)
  const rating = parseFloat((faker.number.float({ min: 0, max: 5, precision: 0.1 }).toFixed(1)))
  const totalRatings = faker.number.int({ min: 0, max: 200 })
  const coverImage = `/covers/${i + 1}.jpg`

  const result = bookStmt.run(
    titleInfo.title,
    titleInfo.author,
    isbn,
    year,
    faker.company.name(),
    description,
    rating,
    totalRatings
  )

  const bookId = result.lastInsertRowid

  // Assign genre - use one of the existing genres
  const genre = genres[genreIndex % genres.length]
  bookGenreStmt.run(bookId, genre.id)
}

console.log('Inserted 5200 books with genres')

// Insert some library locations
const locationStmt = db.prepare('INSERT INTO libraryLocations (name, address, city, state, postalCode, phone) VALUES (?, ?, ?, ?, ?, ?)')

const locations = [
  ['Downtown Library', '123 Book Street', 'Portland', 'OR', '97201', '505-555-0100'],
  ['Riverside Branch', '456 River Road', 'Seattle', 'WA', '98101', '505-555-0101'],
  ['Hilltop Location', '789 Hill Ave', 'Denver', 'CO', '80202', '505-555-0102'],
  ['Rare Book Archive', '321 Silk Road', 'Boston', 'MA', '02101', '505-555-0103'],
]

for (const loc of locations) {
  locationStmt.run(...loc)
}
console.log(`Inserted ${locations.length} library locations`)

// Insert book copies for each book at each location
const copyStmt = db.prepare('INSERT INTO bookCopies (bookId, locationId, totalCopies, availableCopies) VALUES (?, ?, ?, ?)')

for (let i = 0; i < 5200; i++) {
  for (let j = 0; j < locations.length; j++) {
    copyStmt.run(i + 1, j + 1, 5, 5)
  }
}
console.log('Inserted book copies')

// Close
db.close()
console.log('Seed complete! Total: 5200 books across 4 locations')
