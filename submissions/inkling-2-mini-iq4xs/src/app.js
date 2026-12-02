const fs = require('node:fs');
const path = require('node:path');

const auth = require('./auth');
const catalog = require('./catalog');
const loans = require('./loans');
const { esc, nowIso } = require('./helpers');
const t = require('./templates');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const STATIC_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function redirect(res, location, status = 303) {
  res.writeHead(status, { 'Location': location, 'Cache-Control': 'no-store' });
  res.end();
}

function html(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseForm(body) {
  const params = new URLSearchParams(body);
  const out = {};
  for (const [k, v] of params) out[k] = v;
  return out;
}

function serveStatic(res, urlPath) {
  const rel = urlPath.replace(/^\/static\//, '');
  const file = path.resolve(PUBLIC_DIR, rel);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403); res.end(); return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return;
  }
  const type = STATIC_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600' });
  fs.createReadStream(file).pipe(res);
}

async function readBodySafe(req) {
  try { return await readBody(req); } catch { return ''; }
}

function homePage(db) {
  const stats = catalog.homeStats(db);
  const recentReviews = catalog.recentReviews(db, 6);
  const recentBooks = catalog.recentBooks(db, 8);
  return t.layout({
    title: 'The Athenaeum',
    stats,
    body: t.homeBody({ stats, recentReviews, recentBooks }),
    active: 'home',
  });
}

function catalogPage(db, url, session) {
  const q = (url.searchParams.get('q') || '').trim();
  const subject = (url.searchParams.get('subject') || '').trim() || null;
  const locationId = parseInt(url.searchParams.get('location') || '', 10) || null;
  const sort = url.searchParams.get('sort') || (q ? 'relevance' : 'newest');
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const limit = 40;
  const total = catalog.countBooks(db, { q, subject, locationId });
  const pages = Math.max(1, Math.ceil(total / limit));
  const offset = (page - 1) * limit;
  const rows = catalog.searchBooks(db, { q, subject, locationId, sort, limit, offset });
  const subjects = catalog.listSubjects(db);
  const locations = catalog.listLocations(db);
  const stats = catalog.homeStats(db);
  return t.layout({
    title: q ? `Search: ${q}` : 'The Catalog',
    active: 'catalog',
    session,
    stats,
    body: t.catalogBody({ rows, total, q, subject, locationId, sort, subjects, locations, page, pages, session }),
  });
}

function bookPage(db, url, session, id) {
  const book = catalog.getBook(db, id);
  if (!book) return null;
  const mine = session ? loans.activeOrQueuedFor(db, session.id, book.id) : null;
  const queuePos = mine && mine.status === 'queued' ? loans.queuePosition(db, mine) : null;
  const userReview = session ? book.reviews.find((r) => r.member_id === session.id) : null;
  book.mine_review = !!userReview;
  book.mine_review_rating = userReview ? userReview.rating : null;
  const stats = catalog.homeStats(db);
  return t.layout({
    title: book.title,
    active: 'catalog',
    session,
    stats,
    body: t.bookBody({
      book, session, mine, queuePos,
      message: url.searchParams.get('m'),
      error: url.searchParams.get('err'),
    }),
  });
}

function locationsPage(db, session) {
  const locations = catalog.listLocations(db);
  const stats = catalog.homeStats(db);
  return t.layout({
    title: 'Locations',
    active: 'locations',
    session,
    stats,
    body: t.locationsBody({ locations }),
  });
}

function locationPage(db, session, id) {
  const location = catalog.getLocation(db, id);
  if (!location) return null;
  // List books stored here with availability stats.
  const rows = catalog.booksAtLocation(db, id, 60);
  const stats = catalog.homeStats(db);
  return t.layout({
    title: location.name,
    active: 'locations',
    session,
    stats,
    body: t.locationBody({ location, rows }),
  });
}

function accountPage(db, session, notice, err) {
  const active = db.prepare(`
    SELECT loans.*, books.title, books.author, books.subject
    FROM loans JOIN books ON books.id = loans.book_id
    WHERE loans.member_id = ? AND loans.status = 'active'
    ORDER BY loans.due_at ASC`).all(session.id);
  const queued = db.prepare(`
    SELECT loans.*, books.title, books.author, books.subject
    FROM loans JOIN books ON books.id = loans.book_id
    WHERE loans.member_id = ? AND loans.status = 'queued'
    ORDER BY loans.reserved_at ASC, loans.id ASC`).all(session.id)
    .map((l) => ({ ...l, position: loans.queuePosition(db, l) }));
  const returned = db.prepare(`
    SELECT loans.*, books.title, books.author, books.subject
    FROM loans JOIN books ON books.id = loans.book_id
    WHERE loans.member_id = ? AND loans.status = 'returned'
    ORDER BY loans.returned_at DESC, loans.id DESC LIMIT 8`).all(session.id);
  const stats = catalog.homeStats(db);
  return t.layout({
    title: 'My Shelf',
    active: 'account',
    session,
    stats,
    body: (notice ? `<div class="wrap"><div class="success-box" style="margin-top:32px">${esc(notice)}</div></div>` : '')
      + (err ? `<div class="wrap"><div class="error-box" style="margin-top:32px">${esc(err)}</div></div>` : '')
      + t.accountBody({ active, queued, returned, session }),
  });
}

function loginPage(db, session, url) {
  if (session) return { redirect: '/account' };
  const stats = catalog.homeStats(db);
  return t.layout({
    title: 'Sign in',
    active: 'login',
    session,
    stats,
    body: t.loginBody({ error: url.searchParams.get('err'), notice: url.searchParams.get('m') }),
  });
}

function registerPage(db, session, url) {
  if (session) return { redirect: '/account' };
  const stats = catalog.homeStats(db);
  return t.layout({
    title: 'Join',
    active: 'login',
    session,
    stats,
    body: t.registerBody({ error: url.searchParams.get('err'), notice: url.searchParams.get('m') }),
  });
}

function notFoundPage(db, session) {
  const stats = catalog.homeStats(db);
  return t.layout({
    title: 'Not Found',
    session,
    stats,
    body: t.notFoundBody({}),
  });
}

function createApp(db) {
  return async function handler(req, res) {
    try {
      return await route(req, res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h1>Something went wrong</h1>');
      }
    }
  };

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;

    if (path.startsWith('/static/')) {
      serveStatic(res, path);
      return;
    }

    const session = auth.getSession(db, req.headers.cookie);
    const method = req.method || 'GET';

    if (path === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }

    // --- Static pages ---
    if (path === '/' && method === 'GET') {
      html(res, homePage(db));
      return;
    }

    if (path === '/catalog' && method === 'GET') {
      html(res, catalogPage(db, url, session));
      return;
    }

    if (path === '/locations' && method === 'GET') {
      html(res, locationsPage(db, session));
      return;
    }

    // --- Book detail ---
    let m;
    if (method === 'GET' && (m = path.match(/^\/books\/(\d+)$/))) {
      const result = bookPage(db, url, session, Number(m[1]));
      if (result === null) { html(res, notFoundPage(db, session), 404); return; }
      html(res, result);
      return;
    }
    if (method === 'POST' && (m = path.match(/^\/books\/(\d+)\/reserve$/))) {
      if (!session) { redirect(res, `/login?next=${encodeURIComponent(path)}`); return; }
      const bookId = Number(m[1]);
      const book = catalog.getBook(db, bookId);
      if (!book) { html(res, notFoundPage(db, session), 404); return; }
      const result = loans.reserve(db, session, bookId);
      if (result.kind === 'active') {
        redirect(res, `/books/${bookId}?m=${encodeURIComponent('Copy reserved — it is on loan to you.')}`);
        return;
      }
      if (result.kind === 'queued') {
        redirect(res, `/books/${bookId}?m=${encodeURIComponent('Added to the queue — you will be notified when a copy is returned.')}`);
        return;
      }
      if (result.kind === 'exists') {
        const mine = result.loan;
        redirect(res, `/books/${bookId}?m=${encodeURIComponent(mine.status === 'active' ? 'You already have this copy on loan.' : 'You are already in the queue for this title.')}`);
        return;
      }
    }
    if (method === 'POST' && (m = path.match(/^\/books\/(\d+)\/reviews$/))) {
      if (!session) { redirect(res, `/login?next=${encodeURIComponent(path)}`); return; }
      const bookId = Number(m[1]);
      const book = catalog.getBook(db, bookId);
      if (!book) { html(res, notFoundPage(db, session), 404); return; }
      const form = parseForm(await readBodySafe(req));
      const rating = parseInt(form.rating, 10);
      const body = (form.body || '').trim();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        redirect(res, `/books/${bookId}?err=${encodeURIComponent('Pick a rating from 1 to 5.')}`);
        return;
      }
      if (body.length < 3) {
        redirect(res, `/books/${bookId}?err=${encodeURIComponent('Your review needs at least a few words.')}`);
        return;
      }
      if (body.length > 1000) {
        redirect(res, `/books/${bookId}?err=${encodeURIComponent('Keep it under 1000 characters.')}`);
        return;
      }
      const existing = db.prepare('SELECT id FROM reviews WHERE book_id = ? AND member_id = ?').get(bookId, session.id);
      if (existing) {
        db.prepare('UPDATE reviews SET rating = ?, body = ? WHERE book_id = ? AND member_id = ?').run(rating, body, bookId, session.id);
      } else {
        db.prepare('INSERT INTO reviews (book_id, member_id, rating, body) VALUES (?, ?, ?, ?)').run(bookId, session.id, rating, body);
      }
      redirect(res, `/books/${bookId}?m=${encodeURIComponent('Review saved.')}`);
      return;
    }

    // --- Locations ---
    if (method === 'GET' && (m = path.match(/^\/locations\/(\d+)$/))) {
      const result = locationPage(db, session, Number(m[1]));
      if (result === null) { html(res, notFoundPage(db, session), 404); return; }
      html(res, result);
      return;
    }

    // --- Account ---
    if (path === '/account' && method === 'GET') {
      if (!session) { redirect(res, '/login?next=%2Faccount'); return; }
      const notice = url.searchParams.get('m');
      const err = url.searchParams.get('err');
      html(res, accountPage(db, session, notice, err));
      return;
    }

    // --- Loans ---
    if (method === 'POST' && (m = path.match(/^\/loans\/(\d+)\/(return|renew|cancel)$/))) {
      if (!session) { redirect(res, '/login?next=%2Faccount'); return; }
      const loanId = Number(m[1]);
      const action = m[2];
      const loan = loans.getLoan(db, loanId);
      if (!loan) { redirect(res, '/account?err=' + encodeURIComponent('That request could not be found.')); return; }
      if (action === 'return') {
        const result = loans.returnLoan(db, session, loanId);
        if (result.kind === 'returned') {
          redirect(res, `/account?m=${encodeURIComponent(result.promoted ? 'Returned. The next person in line now has the copy.' : 'Returned. Thank you for keeping the stacks clear.')}`);
          return;
        }
        redirect(res, `/account?err=${encodeURIComponent('This copy is no longer on loan to you.')}`);
        return;
      }
      if (action === 'cancel') {
        const result = loans.cancelLoan(db, session, loanId);
        if (result.kind === 'cancelled') {
          redirect(res, `/account?m=${encodeURIComponent('Request cancelled.')}`);
          return;
        }
        if (result.kind === 'returned') {
          redirect(res, `/account?m=${encodeURIComponent('Copy returned early.')}`);
          return;
        }
        redirect(res, `/account?err=${encodeURIComponent(result.kind === 'forbidden' ? 'That is not your request.' : 'That request can no longer be cancelled.')}`);
        return;
      }
      if (action === 'renew') {
        const result = loans.renewLoan(db, session, loanId);
        if (result.kind === 'renewed') {
          redirect(res, `/account?m=${encodeURIComponent('Renewed — new due date ' + (result.loan ? result.loan.due_at.slice(0, 10) : '') + '.')}`);
          return;
        }
        if (result.kind === 'limit') {
          redirect(res, `/account?err=${encodeURIComponent('This copy has been renewed twice; it must go back on the shelf.')}`);
          return;
        }
        if (result.kind === 'queuewait') {
          redirect(res, `/account?err=${encodeURIComponent('Someone is waiting in the queue for this title — please return it instead.')}`);
          return;
        }
        if (result.kind === 'overdue') {
          redirect(res, `/account?err=${encodeURIComponent('Too late — the due date has passed. Please return the copy.')}`);
          return;
        }
        redirect(res, `/account?err=${encodeURIComponent('Renewal is not available for this copy.')}`);
        return;
      }
    }

    // --- Auth ---
    if (path === '/login' && method === 'GET') {
      const page = loginPage(db, session, url);
      if (page && page.redirect) { redirect(res, page.redirect); return; }
      html(res, page);
      return;
    }
    if (path === '/login' && method === 'POST') {
      const form = parseForm(await readBodySafe(req));
      const identifier = (form.identifier || '').trim();
      const password = form.password || '';
      const member = identifier
        ? db.prepare('SELECT * FROM members WHERE username = ? OR email = ?').get(identifier, identifier)
        : null;
      if (!member || !auth.verifyPassword(password, member.password_hash)) {
        redirect(res, `/login?err=${encodeURIComponent('Invalid username or password.')}`);
        return;
      }
      const token = auth.issueSession(db, member.id);
      res.setHeader('Set-Cookie', auth.sessionCookie(token));
      const next = url.searchParams.get('next');
      redirect(res, next && next.startsWith('/') && !next.startsWith('//') ? next : '/account');
      return;
    }
    if (path === '/register' && method === 'GET') {
      const page = registerPage(db, session, url);
      if (page && page.redirect) { redirect(res, page.redirect); return; }
      html(res, page);
      return;
    }
    if (path === '/register' && method === 'POST') {
      const form = parseForm(await readBodySafe(req));
      const username = (form.username || '').trim();
      const email = (form.email || '').trim();
      const password = form.password || '';
      const err = auth.validateUsername(username) || auth.validateEmail(email) || auth.validatePassword(password);
      if (err) {
        redirect(res, `/register?err=${encodeURIComponent(err)}`);
        return;
      }
      const existing = db.prepare('SELECT id FROM members WHERE username = ? OR email = ?').get(username, email);
      if (existing) {
        redirect(res, `/register?err=${encodeURIComponent('That username or email is already taken.')}`);
        return;
      }
      const info = db.prepare('INSERT INTO members (username, email, password_hash) VALUES (?, ?, ?)').run(username, email, auth.hashPassword(password));
      const token = auth.issueSession(db, info.lastInsertRowid);
      res.setHeader('Set-Cookie', auth.sessionCookie(token));
      redirect(res, '/account?m=' + encodeURIComponent('Welcome to the library.'));
      return;
    }
    if (path === '/logout' && method === 'POST') {
      auth.destroySession(db, req.headers.cookie);
      res.setHeader('Set-Cookie', auth.clearSessionCookie());
      redirect(res, '/');
      return;
    }

    // --- 404 ---
    html(res, notFoundPage(db, session), 404);
  }
}

module.exports = { createApp };
