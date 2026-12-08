import { db } from '@/drizzle/database'
import * as schema from '@/drizzle/schema'
import { eq, sql, count, avg, desc, ilike } from 'drizzle-orm'

// Get all books with filtering and pagination
export async function GET(c) {
  try {
    // Get query parameters
    const search = c.req.query('search') || ''
    const genre = c.req.query('genre') || ''
    const location = c.req.query('location') || ''
    const limit = parseInt(c.req.query('limit') || '20')
    const offset = parseInt(c.req.query('offset') || '0')

    // Build where conditions
    const conditions = []

    if (search) {
      conditions.push(ilike(schema.books.title, `%${search}%`) ||
        ilike(schema.books.author, `%${search}%`) ||
        ilike(schema.books.isbn, `%${search}%`))
    }

    if (genre) {
      conditions.push(exists(
        db.select({ id: schema.bookGenres.bookId })
          .from(schema.bookGenres)
          .where(
            and(
              eq(schema.bookGenres.bookId, schema.books.id),
              ilike(schema.genres.name, genre)
            )
          )
          .limit(1)
      ))
    }

    if (location) {
      conditions.push(exists(
        db.select({ id: schema.bookCopies.bookId })
          .from(schema.bookCopies)
          .innerJoin(schema.libraryLocations, eq(schema.bookCopies.locationId, schema.libraryLocations.id))
          .where(
            and(
              eq(schema.bookCopies.bookId, schema.books.id),
              ilike(schema.libraryLocations.name, location)
            )
          )
          .limit(1)
      ))
    }

    // Get total count for pagination
    const countStmt = db.select({ count: count() }).from(schema.books)
    if (conditions.length > 0) {
      countStmt.where(conditions.reduce((a, b) => a && b))
    }
    const totalResult = await countStmt
    const total = totalResult.length > 0 ? totalResult[0].count : 0

    // Get books with averages and includes
    const books = await db.select({
      id: schema.books.id,
      title: schema.books.title,
      author: schema.books.author,
      isbn: schema.books.isbn,
      publicationYear: schema.books.publicationYear,
      publisher: schema.books.publisher,
      description: schema.books.description,
      coverImage: schema.books.coverImage,
      averageRating: schema.books.averageRating,
      totalRatings: schema.books.totalRatings,
    }).from(schema.books)
      .where(conditions.length > 0 ? sql`${conditions.join(' AND ')}` : undefined)
      .limit(limit)
      .offset(offset)
      .orderBy(desc(schema.books.averageRating))

    return c.json({ books, total })
  } catch (error) {
    console.error('Error fetching books:', error)
    return c.json({ error: 'Failed to fetch books' }, 500)
  }
}

// Get a single book by ID
export async function GETbyId(c) {
  try {
    const id = parseInt(c.req.param('id'))

    const book = await db.select({
      id: schema.books.id,
      title: schema.books.title,
      author: schema.books.author,
      isbn: schema.books.isbn,
      publicationYear: schema.books.publicationYear,
      publisher: schema.books.publisher,
      description: schema.books.description,
      coverImage: schema.books.coverImage,
      averageRating: schema.books.averageRating,
      totalRatings: schema.books.totalRatings,
    }).from(schema.books)
      .where(eq(schema.books.id, id))
      .limit(1)
      .all()

    if (!book.length) {
      return c.json({ error: 'Book not found' }, 404)
    }

    const bookData = book[0]

    // Get genres for this book
    const bookGenres = await db.select({
      name: schema.genres.name,
    }).from(schema.bookGenres)
      .innerJoin(schema.genres, eq(schema.bookGenres.genreId, schema.genres.id))
      .where(eq(schema.bookGenres.bookId, bookData.id))
      .all()

    // Get available locations and copy info
    const copies = await db.select({
      location: schema.libraryLocations.name,
      totalCopies: schema.bookCopies.totalCopies,
      availableCopies: schema.bookCopies.availableCopies,
      status: schema.bookCopies.status,
    }).from(schema.bookCopies)
      .leftJoin(schema.libraryLocations, eq(schema.bookCopies.locationId, schema.libraryLocations.id))
      .where(eq(schema.bookCopies.bookId, bookData.id))
      .all()

    return c.json({
      ...bookData,
      genres: bookGenres.map(g => g.name),
      locations: copies,
    })
  } catch (error) {
    console.error('Error fetching book:', error)
    return c.json({ error: 'Failed to fetch book' }, 500)
  }
}

// Export as Hono route handler
export const onGet = GET
export const onGetById = GETbyId
