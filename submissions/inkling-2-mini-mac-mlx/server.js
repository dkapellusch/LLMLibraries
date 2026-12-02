import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb, ROOT, hashPassword, verifyPassword } from './lib/db.js';
import { coverDataUri } from './lib/covers.js';
import { seed } from './lib/seed.js';

const db = openDb();
const seeded = db.prepare('SELECT COUNT(*) c FROM books').get().c === 0;
if (seeded) seed();

const PORT = Number(process.env.PORT || 8787);
const STATIC_DIR = path.join(ROOT, 'public');
const SESSION_DAYS = 30;
const LOAN_DAYS = 14;

// ---------- helpers ----------
function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}
function sendHtml(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
}
function serveStatic(res, filePath, type) {
  const data = fs.readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(data);
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionMember(req) {
  const token = parseCookies(req).session;
  if (!token) return null;
  const row = db.prepare('SELECT s.token, s.expires_at, m.* FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token = ?').get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, created_at: row.created_at };
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}
function bookRow(row) {
  const loc = db.prepare('SELECT name FROM locations WHERE id = ?').get(row.location_id);
  const active = db.prepare("SELECT COUNT(*) c FROM reservations WHERE book_id = ? AND status = 'reserved'").get(row.id).c;
  const queueCount = db.prepare("SELECT COUNT(*) c FROM reservations WHERE book_id = ? AND status = 'queued'").get(row.id).c;
  const agg = db.prepare('SELECT COUNT(*) n, AVG(rating) avg FROM reviews WHERE book_id = ?').get(row.id);
  return {
    id: row.id, title: row.title, author: row.author, genre: row.genre,
    location: loc ? loc.name : '—', locationId: row.location_id,
    copies: row.copies, available: Math.max(0, row.copies - active),
    queue: queueCount, pages: row.pages, year: row.year, isbn: row.isbn,
    description: row.description, rating: agg.avg ? Math.round(agg.avg * 10) / 10 : null,
    reviewCount: agg.n, cover: coverDataUri(row),
    activeReservation: null, myQueuePosition: null,
  };
}
function attachMemberContext(book, memberId) {
  if (!memberId) return book;
  const res = db.prepare("SELECT * FROM reservations WHERE book_id = ? AND member_id = ? AND status IN ('reserved','queued') ORDER BY created_at DESC LIMIT 1").get(book.id, memberId);
  if (res) {
    book.activeReservation = res.status === 'reserved' ? { id: res.id, dueDate: res.due_date } : null;
    if (res.status === 'queued') {
      const pos = db.prepare("SELECT COUNT(*) c FROM reservations WHERE book_id = ? AND status = 'queued' AND (created_at < ? OR (created_at = ? AND id < ?))").get(book.id, res.created_at, res.created_at, res.id).c;
      book.myQueuePosition = pos + 1;
      book.queuedId = res.id;
    }
  }
  return book;
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method;
  const member = sessionMember(req);

  // static
  if (method === 'GET' && (pathname === '/' || pathname === '/app')) {
    return serveStatic(res, path.join(STATIC_DIR, 'index.html'), 'text/html; charset=utf-8');
  }
  if (method === 'GET' && pathname.startsWith('/static/')) {
    let rel = pathname.slice('/static/'.length);
    if (rel.includes('..')) return sendJson(res, 400, { error: 'Bad path' });
    const file = path.join(STATIC_DIR, rel);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return sendJson(res, 404, { error: 'Not found' });
    const ext = path.extname(file);
    const type = ext === '.css' ? 'text/css; charset=utf-8' : ext === '.js' ? 'text/javascript; charset=utf-8' : ext === '.svg' ? 'image/svg+xml' : 'application/octet-stream';
    return serveStatic(res, file, type);
  }

  if (pathname.startsWith('/api/')) {
    try { return await handleApi(req, res, pathname, url, method, member); }
    catch (err) {
      console.error(err);
      return sendJson(res, 500, { error: 'Internal error' });
    }
  }
  return serveStatic(res, path.join(STATIC_DIR, 'index.html'), 'text/html; charset=utf-8');
}

async function handleApi(req, res, p, url, method, member) {
  // auth
  if (p === '/api/register' && method === 'POST') {
    const { email, name, password } = await readBody(req);
    if (!email || !name || !password || password.length < 8) return sendJson(res, 400, { error: 'Name, email and an 8+ character password are required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'A valid email is required.' });
    const normalized = email.trim().toLowerCase();
    if (db.prepare('SELECT id FROM members WHERE email = ?').get(normalized)) return sendJson(res, 409, { error: 'That email is already registered.' });
    const info = db.prepare('INSERT INTO members(email,name,password_hash) VALUES(?,?,?)').run(normalized, name.trim(), hashPassword(password));
    return startSession(res, info.lastInsertRowid, { id: Number(info.lastInsertRowid), email: normalized, name: name.trim() });
  }
  if (p === '/api/login' && method === 'POST') {
    const { email, password } = await readBody(req);
    const row = db.prepare('SELECT * FROM members WHERE email = ?').get(String(email || '').trim().toLowerCase());
    if (!row || !verifyPassword(String(password || ''), row.password_hash)) return sendJson(res, 401, { error: 'Incorrect email or password.' });
    return startSession(res, row.id, { id: row.id, email: row.email, name: row.name });
  }
  if (p === '/api/logout' && method === 'POST') {
    const token = parseCookies(req).session;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    return res.end('{"ok":true}');
  }
  if (p === '/api/me' && method === 'GET') {
    return sendJson(res, 200, { member: member ? { id: member.id, email: member.email, name: member.name } : null });
  }

  // locations
  if (p === '/api/locations' && method === 'GET') {
    const rows = db.prepare('SELECT l.*, (SELECT COUNT(*) FROM books b WHERE b.location_id = l.id) bookCount FROM locations l ORDER BY l.name').all();
    return sendJson(res, 200, { locations: rows });
  }

  // books
  if (p === '/api/books' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    const location = url.searchParams.get('location');
    const genre = url.searchParams.get('genre');
    const sort = url.searchParams.get('sort') || 'title';
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const pageSize = Math.min(60, Math.max(1, Number(url.searchParams.get('pageSize') || 24)));
    const clauses = []; const params = [];
    if (q) { clauses.push('(title LIKE ? OR author LIKE ? OR genre LIKE ?)'); const like = `%${q}%`; params.push(like, like, like); }
    if (location) { clauses.push('location_id = ?'); params.push(Number(location)); }
    if (genre) { clauses.push('genre = ?'); params.push(genre); }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    const order = sort === 'author' ? 'author ASC' : sort === 'year' ? 'year DESC' : sort === 'rating' ? 'id ASC' : sort === 'recent' ? 'id DESC' : 'title ASC';
    const total = db.prepare(`SELECT COUNT(*) c FROM books ${where}`).get(...params).c;
    // for rating sort use average via join
    let rows;
    if (sort === 'rating') {
      rows = db.prepare(`SELECT b.*, AVG(r.rating) avg FROM books b LEFT JOIN reviews r ON r.book_id = b.id ${where.replace(/\b(title|author|genre|location_id)\b/g, 'b.$1')} GROUP BY b.id ORDER BY avg DESC NULLS LAST LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize);
    } else {
      rows = db.prepare(`SELECT * FROM books ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize);
    }
    return sendJson(res, 200, {
      books: rows.map((b) => attachMemberContext(bookRow(b), member?.id)),
      total, page, pageSize, pages: Math.ceil(total / pageSize),
      genres: db.prepare('SELECT DISTINCT genre FROM books ORDER BY genre').all().map((g) => g.genre),
    });
  }

  const bookMatch = p.match(/^\/api\/books\/(\d+)$/);
  if (bookMatch && method === 'GET') {
    const row = db.prepare('SELECT * FROM books WHERE id = ?').get(Number(bookMatch[1]));
    if (!row) return sendJson(res, 404, { error: 'Book not found' });
    const book = attachMemberContext(bookRow(row), member?.id);
    const reviews = db.prepare('SELECT r.*, m.name FROM reviews r JOIN members m ON m.id = r.member_id WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 20').all(row.id).map((r) => ({
      id: r.id, rating: r.rating, body: r.body, member: r.name, created_at: r.created_at, mine: member && member.id === r.member_id,
    }));
    return sendJson(res, 200, { book, reviews });
  }

  const reviewMatch = p.match(/^\/api\/books\/(\d+)\/reviews$/);
  if (reviewMatch && method === 'POST') {
    if (!member) return sendJson(res, 401, { error: 'Members only.' });
    const { rating, body } = await readBody(req);
    const ratingNum = Number(rating);
    if (!ratingNum || ratingNum < 1 || ratingNum > 5) return sendJson(res, 400, { error: 'Rating must be 1–5.' });
    if (!body || String(body).trim().length < 3) return sendJson(res, 400, { error: 'A short note is required.' });
    const book = db.prepare('SELECT id FROM books WHERE id = ?').get(Number(reviewMatch[1]));
    if (!book) return sendJson(res, 404, { error: 'Book not found' });
    db.prepare('INSERT INTO reviews(book_id, member_id, rating, body) VALUES(?,?,?,?) ON CONFLICT(book_id, member_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, created_at = datetime(\'now\')').run(book.id, member.id, ratingNum, String(body).trim().slice(0, 2000));
    return sendJson(res, 201, { ok: true });
  }

  const reserveMatch = p.match(/^\/api\/books\/(\d+)\/reserve$/);
  if (reserveMatch && method === 'POST') {
    if (!member) return sendJson(res, 401, { error: 'Members only.' });
    const bookId = Number(reserveMatch[1]);
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
    if (!book) return sendJson(res, 404, { error: 'Book not found' });
    const existing = db.prepare("SELECT * FROM reservations WHERE book_id = ? AND member_id = ? AND status IN ('reserved','queued')").get(bookId, member.id);
    if (existing) return sendJson(res, 409, { error: existing.status === 'queued' ? 'Already in the queue.' : 'Already reserved.' });
    const active = db.prepare("SELECT COUNT(*) c FROM reservations WHERE book_id = ? AND status = 'reserved'").get(bookId).c;
    const available = book.copies - active;
    if (available > 0) {
      const due = new Date(Date.now() + LOAN_DAYS * 86400000).toISOString().slice(0, 10);
      const info = db.prepare("INSERT INTO reservations(book_id, member_id, status, due_date) VALUES(?,?,'reserved',?)").run(bookId, member.id, due);
      return sendJson(res, 201, { ok: true, status: 'reserved', id: Number(info.lastInsertRowid), dueDate: due });
    }
    const info = db.prepare("INSERT INTO reservations(book_id, member_id, status) VALUES(?,?,'queued')").run(bookId, member.id);
    const pos = db.prepare("SELECT COUNT(*) c FROM reservations WHERE book_id = ? AND status = 'queued' AND created_at <= ? AND id >= ?").get(bookId, db.prepare('SELECT created_at FROM reservations WHERE id = ?').get(Number(info.lastInsertRowid)).created_at, Number(info.lastInsertRowid)).c;
    return sendJson(res, 201, { ok: true, status: 'queued', id: Number(info.lastInsertRowid), queuePosition: pos });
  }

  if (p === '/api/reservations' && method === 'GET') {
    if (!member) return sendJson(res, 401, { error: 'Members only.' });
    const rows = db.prepare('SELECT r.*, b.title, b.author FROM reservations r JOIN books b ON b.id = r.book_id WHERE r.member_id = ? ORDER BY r.created_at DESC LIMIT 50').all(member.id);
    return sendJson(res, 200, { reservations: rows.map((r) => ({ ...r, dueDate: r.due_date, createdAt: r.created_at, returnedAt: r.returned_at })) });
  }

  const returnMatch = p.match(/^\/api\/reservations\/(\d+)\/return$/);
  if (returnMatch && method === 'POST') {
    if (!member) return sendJson(res, 401, { error: 'Members only.' });
    const row = db.prepare('SELECT * FROM reservations WHERE id = ? AND member_id = ?').get(Number(returnMatch[1]), member.id);
    if (!row) return sendJson(res, 404, { error: 'Reservation not found' });
    if (row.status === 'returned') return sendJson(res, 409, { error: 'Already returned.' });
    if (row.status === 'queued') {
      db.prepare("UPDATE reservations SET status = 'returned', returned_at = datetime('now') WHERE id = ?").run(row.id);
      return sendJson(res, 200, { ok: true, status: 'cancelled' });
    }
    db.prepare("UPDATE reservations SET status = 'returned', returned_at = datetime('now') WHERE id = ?").run(row.id);
    // promote oldest queued reservation for the same book
    const next = db.prepare("SELECT * FROM reservations WHERE book_id = ? AND status = 'queued' ORDER BY created_at ASC, id ASC LIMIT 1").get(row.book_id);
    if (next) {
      const due = new Date(Date.now() + LOAN_DAYS * 86400000).toISOString().slice(0, 10);
      db.prepare("UPDATE reservations SET status = 'reserved', due_date = ? WHERE id = ?").run(due, next.id);
    }
    return sendJson(res, 200, { ok: true, status: 'returned', promotedQueue: next ? next.id : null });
  }

  const renewMatch = p.match(/^\/api\/reservations\/(\d+)\/renew$/);
  if (renewMatch && method === 'POST') {
    if (!member) return sendJson(res, 401, { error: 'Members only.' });
    const row = db.prepare('SELECT * FROM reservations WHERE id = ? AND member_id = ?').get(Number(renewMatch[1]), member.id);
    if (!row) return sendJson(res, 404, { error: 'Reservation not found' });
    if (row.status !== 'reserved') return sendJson(res, 409, { error: 'Only active reservations can be renewed.' });
    const due = new Date(Date.now() + LOAN_DAYS * 86400000).toISOString().slice(0, 10);
    db.prepare('UPDATE reservations SET due_date = ? WHERE id = ?').run(due, row.id);
    return sendJson(res, 200, { ok: true, dueDate: due });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

function startSession(res, memberId, member) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO sessions(token, member_id, expires_at) VALUES(?,?,?)').run(token, memberId, expires);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
  res.end(JSON.stringify({ member }));
}

const server = http.createServer(handle);
server.listen(PORT, () => {
  const count = db.prepare('SELECT COUNT(*) c FROM books').get().c;
  console.log(`The Reading List — ${count.toLocaleString()} books`);
  console.log(`Serving on http://localhost:${PORT}`);
});

export { server, db };
