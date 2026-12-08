import { db } from '@/drizzle/database'
import * as schema from '@/drizzle/schema'
import { eq, sql, avg } from 'drizzle-orm'

// Submit a new review
export async function POST(c) {
  try {
    const body = await c.req.json()
    const { bookId, userId, rating, reviewText } = body

    if (!bookId || !userId || !rating) {
      return c.json({ error: 'bookId, userId, and rating are required' }, 400)
    }

    if (rating < 1 || rating > 5) {
      return c.json({ error: 'Rating must be between 1 and 5' }, 400)
    }

    // Check if user already reviewed this book
    const existingReview = await db.select({
      id: schema.bookReviews.id,
      rating: schema.bookReviews.rating,
    }).from(schema.bookReviews)
      .where(
        and(
          eq(schema.bookReviews.bookId, bookId),
          eq(schema.bookReviews.userId, userId)
        )
      )
      .limit(1)
      .all()

    if (existingReview.length > 0) {
      return c.json({ error: 'You have already reviewed this book' }, 409)
    }

    // Insert the review
    const result = await db.insert(schema.bookReviews).values({
      bookId,
      userId,
      rating,
      reviewText: reviewText || null,
    }).returning({ id: schema.bookReviews.id })

    // Update book average rating
    const currentBook = await db.select({
      averageRating: schema.books.averageRating,
      totalRatings: schema.books.totalRatings,
    }).from(schema.books)
      .where(eq(schema.books.id, bookId))
      .limit(1)
      .all()

    if (currentBook.length > 0) {
      const { averageRating, totalRatings: currentTotal } = currentBook[0]
      const newTotal = currentTotal + 1
      const newAverage = ((averageRating * currentTotal) + rating) / newTotal

      await db.update(schema.books)
        .set({
          averageRating: newAverage,
          totalRatings: newTotal,
        })
        .where(eq(schema.books.id, bookId))
    } else {
      // First review
      await db.update(schema.books)
        .set({
          averageRating: rating,
          totalRatings: 1,
        })
        .where(eq(schema.books.id, bookId))
    }

    return c.json({
      review: {
        id: result[0].id,
        rating,
        reviewText: reviewText,
      },
      message: 'Review submitted successfully',
      newAverageRating: newAverage,
      newTotalRatings: newTotal,
    }, 201)
  } catch (error) {
    console.error('Error submitting review:', error)
    return c.json({ error: 'Failed to submit review' }, 500)
  }
}

// Get reviews for a book
export async function GET(c) {
  try {
    const bookId = c.req.query('bookId')

    if (!bookId) {
      return c.json({ error: 'bookId query parameter required' }, 400)
    }

    // Get all reviews for this book
    const reviews = await db.select({
      id: schema.bookReviews.id,
      rating: schema.bookReviews.rating,
      reviewText: schema.bookReviews.reviewText,
      createdAt: schema.bookReviews.createdAt,
    }).from(schema.bookReviews)
      .where(eq(schema.bookReviews.bookId, parseInt(bookId)))
      .orderBy(schema.bookReviews.createdAt.desc())

    // Get average rating from books table
    const bookStats = await db.select({
      averageRating: schema.books.averageRating,
      totalRatings: schema.books.totalRatings,
    }).from(schema.books)
      .where(eq(schema.books.id, parseInt(bookId)))
      .limit(1)
      .all()

    return c.json({
      reviews: reviews.map(r => ({
        rating: r.rating,
        reviewText: r.reviewText ? `[${r.reviewText}]` : '',
        createdAt: r.createdAt,
      })),
      averageRating: bookStats.length > 0 ? bookStats[0].averageRating : 0,
      totalRatings: bookStats.length > 0 ? bookStats[0].totalRatings : 0,
    })
  } catch (error) {
    console.error('Error fetching reviews:', error)
    return c.json({ error: 'Failed to fetch reviews' }, 500)
  }
}
