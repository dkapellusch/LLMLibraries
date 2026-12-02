// Auth: scrypt password hashing, session tokens, cookie handling, CSRF.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }).toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 6) return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'hex');
  const candidate = scryptSync(password, salt, expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(candidate, expected);
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(bytes = 32) {
  return randomBytes(bytes).toString('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

export function sessionCookie(token, { maxAge = 60 * 60 * 24 * 30 } = {}) {
  return `sid=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

export function csrfCookie(token, { maxAge = 60 * 60 * 24 * 30 } = {}) {
  // Readable by the client is intentional: the token is echoed in forms,
  // and the double-submit cookie is what guards state-changing requests.
  return `csrf=${encodeURIComponent(token)}; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

export function flashCookie(message, { maxAge = 60 * 60 } = {}) {
  // A one-shot message rendered on the next response. Not httpOnly:
  // it is cleared server-side and never used for authorization.
  return `flash=${encodeURIComponent(message)}; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCookie(name) {
  return `${name}=; Path=/; SameSite=Lax; Max-Age=0`;
}

export function getUserIdFromSession(db, sid) {
  if (!sid) return null;
  const row = db
    .prepare(
      `SELECT s.token, s.user_id, u.id AS user_id, u.username, u.email, u.display_name, u.created_at AS user_created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .get(hashToken(sid), new Date().toISOString());
  if (!row) return null;
  return { id: row.user_id, username: row.username, email: row.email, display_name: row.display_name };
}
