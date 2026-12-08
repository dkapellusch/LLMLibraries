import Database from 'better-sqlite3'
import * as schema from './schema'

// Create database
const sqlite = new Database('./library.db')

// Define table creation order based on dependencies
const tableOrder = [
  'users',
  'genres',
  'books',
  'bookGenres',
  'bookReviews',
  'libraryLocations',
  'bookCopies',
  'reservations',
  'renewals'
]

// Column definitions for each table
const columnDefs: Record<string, string> = {
  users: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL UNIQUE,
    "password" TEXT NOT NULL
  `,
  genres: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL UNIQUE,
    "description" TEXT
  `,
  books: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "isbn" TEXT NOT NULL UNIQUE,
    "publicationYear" INTEGER,
    "publisher" TEXT,
    "description" TEXT NOT NULL,
    "coverImage" TEXT,
    "averageRating" REAL DEFAULT 0,
    "totalRatings" INTEGER DEFAULT 0
  `,
  bookGenres: `
    "bookId" INTEGER NOT NULL,
    "genreId" INTEGER NOT NULL,
    PRIMARY KEY ("bookId", "genreId")
  `,
  bookReviews: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "bookId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "rating" INTEGER NOT NULL,
    "reviewText" TEXT
  `,
  libraryLocations: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "phone" TEXT,
    "latitude" REAL,
    "longitude" REAL
  `,
  bookCopies: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "bookId" INTEGER NOT NULL,
    "locationId" INTEGER NOT NULL,
    "totalCopies" INTEGER NOT NULL DEFAULT 1,
    "availableCopies" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT DEFAULT 'active'
  `,
  reservations: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "bookId" INTEGER NOT NULL,
    "locationId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "queuePosition" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT DEFAULT 'active'
  `,
  renewals: `
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "reservationId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "bookId" INTEGER NOT NULL,
    "locationId" INTEGER NOT NULL,
    "originalDueDate" TEXT NOT NULL,
    "newDueDate" TEXT NOT NULL,
    "timesRenewed" INTEGER DEFAULT 0
  `
}

for (const tableName of tableOrder) {
  const colDef = columnDefs[tableName]
  if (colDef) {
    sqlite.exec(`CREATE TABLE IF NOT EXISTS "${tableName}" (${colDef})`)
    console.log(`Created table: ${tableName}`)
  }
}

console.log('Database initialized successfully')
sqlite.close()
