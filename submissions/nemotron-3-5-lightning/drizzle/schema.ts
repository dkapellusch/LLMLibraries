import { sqliteTable, text, integer, real, primaryKey } from 'drizzle-orm/sqlite-core'

// Users table for member registration and login
export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  password: text('password').notNull(),
})

// Book genres
export const genres = sqliteTable('genres', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  description: text('description'),
})

// Books table - the main catalog with at least 5000 books
export const books = sqliteTable('books', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  author: text('author').notNull(),
  isbn: text('isbn').notNull().unique(),
  publicationYear: integer('publication_year'),
  publisher: text('publisher'),
  description: text('description').notNull(),
  coverImage: text('cover_image'),
  averageRating: real('average_rating').default(0),
  totalRatings: integer('total_ratings').default(0),
})

// Book genres junction table
export const bookGenres = sqliteTable('book_genres', {
  bookId: integer('book_id').notNull(),
  genreId: integer('genre_id').notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.bookId, t.genreId] }),
}))

// User book reviews
export const bookReviews = sqliteTable('book_reviews', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  bookId: integer('book_id').notNull(),
  userId: integer('user_id').notNull(),
  rating: integer('rating').notNull(), // 1-5
  reviewText: text('review_text'),
})

// Library locations
export const libraryLocations = sqliteTable('library_locations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  state: text('state').notNull(),
  postalCode: text('postal_code').notNull(),
  phone: text('phone'),
  latitude: real('latitude'),
  longitude: real('longitude'),
})

// Book copies at each location
export const bookCopies = sqliteTable('book_copies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  bookId: integer('book_id').notNull(),
  locationId: integer('location_id').notNull(),
  totalCopies: integer('total_copies').notNull().default(1),
  availableCopies: integer('available_copies').notNull().default(1),
  status: text('status').default('active'), // active, maintenance, retired
})

// Reservations/queue for books
export const reservations = sqliteTable('reservations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  bookId: integer('book_id').notNull(),
  locationId: integer('location_id').notNull(),
  userId: integer('user_id').notNull(),
  queuePosition: integer('queue_position').notNull().default(1),
  status: text('status').default('active'), // active, fulfilled, cancelled
})

// Book renewals
export const renewals = sqliteTable('renewals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reservationId: integer('reservation_id').notNull(),
  userId: integer('user_id').notNull(),
  bookId: integer('book_id').notNull(),
  locationId: integer('location_id').notNull(),
  originalDueDate: text('original_due_date').notNull(),
  newDueDate: text('new_due_date').notNull(),
  timesRenewed: integer('times_renewed').default(0),
})
