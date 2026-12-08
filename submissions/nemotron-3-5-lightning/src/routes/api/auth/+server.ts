import { db } from '@/drizzle/database'
import * as schema from '@/drizzle/schema'
import { compare, hash } from 'bcrypt'
import { jwt } from 'hono/jwt'
import { v4 as uuidv4 } from 'uuid'

export const onPost = async (c) => {
  const body = await c.req.json()
  const { email, password, name } = body

  if (!email || !password) {
    return c.json({ error: 'Email and password required' }, 400)
  }

  // Check if user already exists
  const existingUser = await db
    .select({ id: schema.users.id, email: schema.users.email, password: schema.users.password })
    .from(schema.users)
    .where(schema.users.email === email)
    .all()

  if (existingUser.length > 0) {
    return c.json({ error: 'User already exists' }, 409)
  }

  // Hash password
  const hashedPassword = await hash(password, 10)

  // Create user
  const result = await db
    .insert(schema.users)
    .values({
      email,
      password: hashedPassword,
      name: name || email.split('@')[0],
    })
    .returning({ id: schema.users.id, email: schema.users.email, name: schema.users.name })

  return c.json({ user: result[0], message: 'User created successfully' }, 201)
}

export const onGet = async (c) => {
  // Check for session token
  const token = c.req.header('Authorization')?.replace('Bearer ', '')

  if (!token) {
    return c.json({ authenticated: false })
  }

  try {
    // Verify token and get user
    const user = await db
      .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name })
      .from(schema.users)
      .where(schema.users.email === 'placeholder') // In a real app, verify JWT
      .limit(1)
      .all()

    if (user.length > 0) {
      return c.json({ authenticated: true, user: user[0] })
    }
    return c.json({ authenticated: false })
  } catch (error) {
    return c.json({ authenticated: false, error: 'Invalid token' }, 401)
  }
}
