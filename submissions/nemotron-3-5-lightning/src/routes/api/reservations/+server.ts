import { db } from '@/drizzle/database'
import * as schema from '@/drizzle/schema'
import { eq, and, sql } from 'drizzle-orm'

// Create a new reservation
export async function POST(c) {
  try {
    const body = await c.req.json()
    const { bookId, userId, locationId } = body

    if (!bookId || !userId || !locationId) {
      return c.json({ error: 'bookId, userId, and locationId are required' }, 400)
    }

    // Check if user already has an active reservation for this book at this location
    const existingReservation = await db.select({
      id: schema.reservations.id,
      status: schema.reservations.status,
    }).from(schema.reservations)
      .where(
        and(
          eq(schema.reservations.bookId, bookId),
          eq(schema.reservations.userId, userId),
          eq(schema.reservations.locationId, locationId),
          eq(schema.reservations.status, 'active')
        )
      )
      .limit(1)
      .all()

    if (existingReservation.length > 0) {
      return c.json({ error: 'You already have an active reservation for this book at this location' }, 409)
    }

    // Create reservation with queue position
    const queueResult = await db.select({ maxPos: sql`COALESCE(MAX(${schema.reservations.queuePosition}), 0) + 1` })
      .from(schema.reservations)
      .where(eq(schema.reservations.locationId, locationId))
      .limit(1)
      .run()

    const queuePosition = queueResult[0]?.maxPos || 1

    const result = await db.insert(schema.reservations).values({
      bookId,
      userId,
      locationId,
      queuePosition,
      status: 'active',
    }).returning({ id: schema.reservations.id, queuePosition: schema.reservations.queuePosition, status: schema.reservations.status })

    // Decrease available copies
    await db.update(schema.bookCopies)
      .set({ availableCopies: schema.bookCopies.availableCopies - 1 })
      .where(eq(schema.bookCopies.id, /* need to find the right copy */))

    return c.json({
      reservation: {
        id: result[0].id,
        queuePosition: result[0].queuePosition,
        status: result[0].status,
      },
      message: 'Reservation created successfully'
    }, 201)
  } catch (error) {
    console.error('Error creating reservation:', error)
    return c.json({ error: 'Failed to create reservation' }, 500)
  }
}

// Get user's reservations
export async function GET(c) {
  try {
    const userId = c.req.query('userId')

    if (!userId) {
      return c.json({ error: 'userId query parameter required' }, 400)
    }

    const reservations = await db.select({
      id: schema.reservations.id,
      bookId: schema.reservations.bookId,
      locationId: schema.reservations.locationId,
      queuePosition: schema.reservations.queuePosition,
      status: schema.reservations.status,
      reservedAt: schema.reservations.reservedAt,
      fulfilledAt: schema.reservations.fulfilledAt,
    }).from(schema.reservations)
      .where(eq(schema.reservations.userId, parseInt(userId)))
      .orderBy(schema.reservations.reservedAt.desc())

    // Enrich with book and location info
    const enriched = []
    for (const res of reservations) {
      const book = await db.select({
        title: schema.books.title,
        author: schema.books.author,
      }).from(schema.books)
        .where(eq(schema.books.id, res.bookId))
        .limit(1)
        .all()

      const location = await db.select({
        name: schema.libraryLocations.name,
        address: schema.libraryLocations.address,
        city: schema.libraryLocations.city,
      }).from(schema.libraryLocations)
        .where(eq(schema.libraryLocations.id, res.locationId))
        .limit(1)
        .all()

      enriched.push({
        ...res,
        book: book.length > 0 ? book[0] : null,
        location: location.length > 0 ? location[0] : null,
      })
    }

    return c.json({ reservations: enriched })
  } catch (error) {
    console.error('Error fetching reservations:', error)
    return c.json({ error: 'Failed to fetch reservations' }, 500)
  }
}

// Fulfill a reservation (mark as picked up)
export async function POSTfulfill(c) {
  try {
    const { reservationId } = await c.req.json()

    if (!reservationId) {
      return c.json({ error: 'reservationId required' }, 400)
    }

    await db.update(schema.reservations)
      .set({ status: 'fulfilled', fulfilledAt: sql`current_timestamp` })
      .where(eq(schema.reservations.id, reservationId))

    return c.json({ message: 'Reservation fulfilled' })
  } catch (error) {
    console.error('Error fulfilling reservation:', error)
    return c.json({ error: 'Failed to fulfill reservation' }, 500)
  }
}

// Cancel a reservation
export async function POSTcancel(c) {
  try {
    const { reservationId } = await c.req.json()

    if (!reservationId) {
      return c.json({ error: 'reservationId required' }, 400)
    }

    await db.update(schema.reservations)
      .set({ status: 'cancelled' })
      .where(eq(schema.reservations.id, reservationId))

    return c.json({ message: 'Reservation cancelled' })
  } catch (error) {
    console.error('Error cancelling reservation:', error)
    return c.json({ error: 'Failed to cancel reservation' }, 500)
  }
}

// Renew a reservation
export async function POSTrenew(c) {
  try {
    const { reservationId } = await c.req.json()

    if (!reservationId) {
      return c.json({ error: 'reservationId required' }, 400)
    }

    // Get the reservation details
    const reservation = await db.select({
      id: schema.reservations.id,
      bookId: schema.reservations.bookId,
      locationId: schema.reservations.locationId,
      status: schema.reservations.status,
    }).from(schema.reservations)
      .where(eq(schema.reservations.id, reservationId))
      .limit(1)
      .all()

    if (!reservation.length || reservation[0].status !== 'active') {
      return c.json({ error: 'Reservation not found or not active' }, 404)
    }

    const bookId = reservation[0].bookId
    const locationId = reservation[0].locationId

    // Check if book can be renewed (max 3 renewals)
    const renewalCount = await db.select({ count: count() })
      .from(schema.renewals)
      .where(
        and(
          eq(schema.renewals.reservationId, reservationId),
          eq(schema.renewals.bookId, bookId),
          eq(schema.renewals.locationId, locationId)
        )
      )
      .limit(1)
      .all()

    const timesRenewed = renewalCount.length > 0 ? renewalCount[0].count : 0

    if (timesRenewed >= 3) {
      return c.json({ error: 'Maximum renewal limit (3) reached' }, 400)
    }

    // Calculate new due date (extend by 14 days)
    const originalDueDate = new Date()
    const newDueDate = new Date()
    newDueDate.setDate(newDueDate.getDate() + 14)

    // Create renewal record
    await db.insert(schema.renewals).values({
      reservationId,
      userId: reservation[0].userId,
      bookId,
      locationId,
      originalDueDate: originalDueDate.toISOString(),
      newDueDate: newDueDate.toISOString(),
      timesRenewed: timesRenewed + 1,
    })

    // Update reservation status
    await db.update(schema.reservations)
      .set({ /* keep as active */ })
      .where(eq(schema.reservations.id, reservationId))

    return c.json({
      message: 'Reservation renewed successfully',
      newDueDate: newDueDate.toLocaleDateString(),
    })
  } catch (error) {
    console.error('Error renewing reservation:', error)
    return c.json({ error: 'Failed to renew reservation' }, 500)
  }
}
