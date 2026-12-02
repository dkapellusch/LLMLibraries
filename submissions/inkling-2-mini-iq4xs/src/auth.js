const crypto = require('node:crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const candidate = crypto.scryptSync(password, parts[1], 64).toString('hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = Buffer.from(candidate, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function issueSession(db, memberId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, memberId, expires);
  return token;
}

function getSession(db, cookieHeader) {
  const token = parseCookie(cookieHeader, 'sid');
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db.prepare(`
    SELECT s.*, m.id AS member_id_real, m.username, m.email
    FROM sessions s JOIN members m ON m.id = s.member_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now')
  `).get(tokenHash);
  if (!row) return null;
  return { id: row.member_id, username: row.username, email: row.email };
}

function destroySession(db, cookieHeader) {
  const token = parseCookie(cookieHeader, 'sid');
  if (!token) return;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function parseCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function sessionCookie(token) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`;
}

function clearSessionCookie() {
  return 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 200) return 'Password is too long.';
  return null;
}

function validateUsername(username) {
  if (typeof username !== 'string' || username.trim().length < 3) return 'Username must be at least 3 characters.';
  if (username.trim().length > 32) return 'Username must be at most 32 characters.';
  if (!/^[A-Za-z0-9_.-]+$/.test(username.trim())) return 'Username may only contain letters, numbers, dots, dashes and underscores.';
  return null;
}

function validateEmail(email) {
  if (typeof email !== 'string' || email.trim().length < 5) return 'Email is required.';
  if (email.length > 254) return 'Email is too long.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
  return null;
}

module.exports = {
  hashPassword, verifyPassword, issueSession, getSession, destroySession,
  sessionCookie, clearSessionCookie, validatePassword, validateUsername, validateEmail,
};
