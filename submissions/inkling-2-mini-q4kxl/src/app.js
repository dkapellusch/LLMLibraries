// HTTP server: routing, auth, CSRF, flash, redirects.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { layout } from './lib/render.js';
import { homePage } from './pages/home.js';
import { searchPage } from './pages/search.js';
import { detailPage } from './pages/detail.js';
import { accountPage } from './pages/account.js';
import { loginPage, registerPage, notFoundPage } from './pages/auth.js';
import { subjectsPage, locationsPage } from './pages/misc.js';
import {
  hashPassword, verifyPassword, hashToken, newToken,
  parseCookies, sessionCookie, csrfCookie, flashCookie, clearCookie, getUserIdFromSession,
} from './auth.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const DAY_MS = 1000 * 60 * 60 * 24;
const LOAN_DAYS = 14;
const MAX_ACTIVE_LOANS = 6;

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

// Expiry sweep: cancel ready reservations whose window has passed and
// advance the queues of their copies.
function sweepReservations(db, now) {
  const expired = db.prepare(`SELECT copy_id FROM reservations WHERE status = 'ready' AND expires_at <= ?`).all(now);
  if (expired.length === 0) return;
  try {
    db.exec('BEGIN');
    db.prepare(`UPDATE reservations SET status = 'cancelled' WHERE status = 'ready' AND expires_at <= ?`).run(now);
    for (const row of expired) advanceQueue(db, row.copy_id, now);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* no transaction open */ }
    throw err;
  }
}

// Make the earliest queued reservation for a copy ready (48h claim window).
function advanceQueue(db, copyId, now) {
  const next = db.prepare(`
    SELECT * FROM reservations
    WHERE copy_id = ? AND status = 'queued'
    ORDER BY created_at ASC, id ASC
    LIMIT 1
  `).get(copyId);
  if (next) {
    db.prepare(`UPDATE reservations SET status = 'ready', ready_at = ?, expires_at = ? WHERE id = ?`).run(
      now,
      new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      next.id
    );
  }
}

function truncate(s, n) {
  s = String(s || '');
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

function sanitizeNext(next) {
  if (!next || typeof next !== 'string') return '';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes(':')) return '';
  return next;
}

function likeEscape(s) {
  return s.replace(/[%_\\]/g, (m) => '\\' + m);
}

function makeRegex(path) {
  const segs = path.split('/').filter(Boolean).map((seg) => {
    if (seg.startsWith(':')) return '(\\d+)';
    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp('^/' + segs.join('/') + '$');
}

function captureParams(path, m) {
  const names = path.split('/').filter((seg) => seg.startsWith(':')).map((seg) => seg.slice(1));
  const out = {};
  names.forEach((name, i) => { out[name] = m[i + 1]; });
  return out;
}

export function createServer({ db }) {
  // ---------- helpers ----------

  async function readBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks);
  }

  async function parseForm(req) {
    const ct = req.headers['content-type'] || '';
    const raw = await readBody(req);
    if (ct.includes('application/x-www-form-urlencoded')) {
      const params = new URLSearchParams(raw.toString('utf8'));
      const out = {};
      for (const [k, v] of params) out[k] = v;
      return out;
    }
    try {
      return JSON.parse(raw.toString('utf8') || '{}');
    } catch {
      return {};
    }
  }

  function activeReservationCount(copyId) {
    return db.prepare(`SELECT COUNT(*) AS n FROM reservations WHERE copy_id = ? AND status IN ('queued','ready')`).get(copyId).n;
  }

  function isFreeCopy(copyId, now) {
    return db.prepare(`
      SELECT c.* FROM copies c WHERE c.id = ? AND c.status = 'in_library'
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = c.id AND r.status = 'ready' AND r.expires_at > ?)
    `).get(copyId, now);
  }

  // ---------- handlers (return html string or { redirect, flash, ... }) ----------

  const routes = [
    // static assets ----------------------
    {
      method: 'GET',
      path: '/styles.css',
      handler: async (ctx) => {
        const content = await readFile(join(PUBLIC_DIR, 'styles.css'));
        ctx.res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
        ctx.res.end(content);
        ctx.done = true; // response handled
      },
    },
    {
      method: 'GET',
      path: '/favicon.svg',
      handler: async (ctx) => {
        const content = await readFile(join(PUBLIC_DIR, 'favicon.svg'));
        ctx.res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
        ctx.res.end(content);
        ctx.done = true;
      },
    },

    // health ----------------------
    {
      method: 'GET',
      path: '/healthz',
      handler: async (ctx) => {
        const books = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
        const copies = db.prepare('SELECT COUNT(*) AS n FROM copies').get().n;
        ctx.res.writeHead(200, { 'Content-Type': 'application/json' });
        ctx.res.end(JSON.stringify({ ok: true, books, copies }));
        ctx.done = true;
      },
    },

    // pages ----------------------
    {
      method: 'GET',
      path: '/',
      handler: async (ctx) => {
        const content = homePage(ctx);
        ctx.meta = { title: 'Home', current: 'home' };
        return content;
      },
    },
    {
      method: 'GET',
      path: '/subjects',
      handler: async (ctx) => {
        const content = subjectsPage(ctx);
        ctx.meta = { title: 'Subjects', current: 'subjects' };
        return content;
      },
    },
    {
      method: 'GET',
      path: '/locations',
      handler: async (ctx) => {
        const content = locationsPage(ctx);
        ctx.meta = { title: 'Locations', current: 'locations' };
        return content;
      },
    },

    // search ----------------------
    {
      method: 'GET',
      path: '/search',
      handler: async (ctx) => {
        const { query } = ctx;
        const q = (query.get('q') || '').trim();
        const subject = (query.get('subject') || '').trim() || null;
        const loc = (query.get('loc') || '').trim();
        const locId = loc ? Number(loc) : null;
        const sort = (query.get('sort') || 'relevance').trim();
        const sortOpt = ['relevance', 'title', 'year', 'rating', 'newest'].includes(sort) ? sort : 'relevance';
        const page = Math.max(1, Number(query.get('page') || '1') || 1);
        const pageSize = 24;

        const now = new Date().toISOString();
        const like = q ? likeEscape(q) : null;
        const likeTokens = like ? `%${like}%` : null;

        const whereParts = [];
        const args = [];
        if (subject) {
          whereParts.push(`b.subject = ?`);
          args.push(subject);
        }
        if (likeTokens) {
          whereParts.push(`(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR b.publisher LIKE ? ESCAPE '\\' OR b.subject LIKE ? ESCAPE '\\' OR b.isbn LIKE ? ESCAPE '\\' OR b.edition LIKE ? ESCAPE '\\')`);
          for (let i = 0; i < 6; i++) args.push(likeTokens);
        }
        if (locId && Number.isFinite(locId)) {
          whereParts.push(`EXISTS (SELECT 1 FROM copies cl WHERE cl.book_id = b.id AND cl.location_id = ? AND cl.status = 'in_library' AND NOT EXISTS (SELECT 1 FROM reservations r2 WHERE r2.copy_id = cl.id AND r2.status = 'ready' AND r2.expires_at > ?))`);
          args.push(locId, now);
        }
        const where = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

        const total = db.prepare(`SELECT COUNT(*) AS n FROM books b ${where}`).get(...args).n;

        let orderClause;
        if (sortOpt === 'title') orderClause = `ORDER BY b.title COLLATE NOCASE ASC`;
        else if (sortOpt === 'year') orderClause = `ORDER BY b.year DESC`;
        else if (sortOpt === 'rating') orderClause = `ORDER BY avg_rating DESC NULLS LAST, b.title COLLATE NOCASE ASC`;
        else if (sortOpt === 'newest') orderClause = `ORDER BY b.id DESC`;
        else if (likeTokens) {
          orderClause = `ORDER BY CASE
            WHEN b.title LIKE ? ESCAPE '\\' THEN 0
            WHEN b.author LIKE ? ESCAPE '\\' THEN 1
            WHEN b.publisher LIKE ? ESCAPE '\\' THEN 2
            WHEN b.subject LIKE ? ESCAPE '\\' THEN 3
            WHEN b.isbn LIKE ? ESCAPE '\\' THEN 4
            ELSE 5
          END ASC, b.year DESC`;
        } else {
          orderClause = `ORDER BY b.title COLLATE NOCASE ASC`;
        }

        // Placeholders must be bound in text order:
        //   subquery (SELECT) → WHERE → ORDER BY relevance → LIMIT/OFFSET
        const orderArgs = [now, ...args];
        if (sortOpt === 'relevance' && likeTokens) {
          for (let i = 0; i < 5; i++) orderArgs.push(likeTokens);
        }

        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const offset = (page - 1) * pageSize;

        const results = db.prepare(`
          SELECT b.*,
            COUNT(r.id) AS review_count,
            AVG(r.rating) AS avg_rating,
            (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id AND c.status = 'in_library'
              AND NOT EXISTS (SELECT 1 FROM reservations r3 WHERE r3.copy_id = c.id AND r3.status = 'ready' AND r3.expires_at > ?)) AS available_copies,
            (SELECT COUNT(*) FROM copies c2 WHERE c2.book_id = b.id) AS total_copies
          FROM books b
          LEFT JOIN reviews r ON r.book_id = b.id
          ${where}
          GROUP BY b.id
          ${orderClause}
          LIMIT ? OFFSET ?
        `).all(...orderArgs, pageSize, offset);

        ctx.searchParams = {
          page,
          totalPages,
          results,
          total,
          pageSize,
          q,
          subject,
          loc: locId ? String(locId) : '',
          sort: sortOpt,
        };
        const content = searchPage(ctx);
        ctx.meta = { title: q ? `Search: ${q}` : (subject || 'Collection'), current: 'search', wide: true, description: 'Browse the collection of rare books.' };
        return content;
      },
    },

    // book detail ----------------------
    {
      method: 'GET',
      path: '/books/:id',
      handler: async (ctx) => {
        const id = Number(ctx.params.id);
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
        if (!book) return { notFound: true };

        const now = new Date().toISOString();

        const copiesRaw = db.prepare(`
          SELECT c.*, l.name AS location_name
          FROM copies c JOIN locations l ON l.id = c.location_id
          WHERE c.book_id = ?
          ORDER BY l.name ASC, c.barcode ASC
        `).all(id);

        const copies = copiesRaw.map((c) => {
          const reservations = db.prepare(`
            SELECT r.*, u.display_name AS owner_name
            FROM reservations r JOIN users u ON u.id = r.user_id
            WHERE r.copy_id = ? AND r.status IN ('queued','ready')
            ORDER BY r.created_at ASC, r.id ASC
          `).all(c.id);

          let queuePosition = null;
          if (ctx.user) {
            const mine = reservations.find((r) => r.user_id === ctx.user.id && r.status === 'queued');
            if (mine) {
              queuePosition = reservations.filter((r) => r.status === 'queued' && (r.created_at < mine.created_at || (r.created_at === mine.created_at && r.id < mine.id))).length + 1;
            }
          }
          return { ...c, reservations, queue_position_for_user: queuePosition };
        });

        const reviews = db.prepare(`
          SELECT r.*, u.display_name, u.username
          FROM reviews r JOIN users u ON u.id = r.user_id
          WHERE r.book_id = ?
          ORDER BY r.updated_at DESC, r.id DESC
        `).all(id);

        const stats = db.prepare(`SELECT COUNT(*) AS count, AVG(rating) AS avg FROM reviews WHERE book_id = ?`).get(id);

        const related = db.prepare(`
          SELECT b.*,
            COUNT(r.id) AS review_count,
            AVG(r.rating) AS avg_rating,
            (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id AND c.status = 'in_library'
              AND NOT EXISTS (SELECT 1 FROM reservations r3 WHERE r3.copy_id = c.id AND r3.status = 'ready' AND r3.expires_at > ?)) AS available_copies,
            (SELECT COUNT(*) FROM copies c2 WHERE c2.book_id = b.id) AS total_copies
          FROM books b LEFT JOIN reviews r ON r.book_id = b.id
          WHERE b.subject = ? AND b.id != ?
          GROUP BY b.id
          ORDER BY avg_rating DESC NULLS LAST, review_count DESC
          LIMIT 4
        `).all(now, book.subject, id);

        ctx.detail = { book, copies, reviews, stats: { count: stats.count || 0, avg: stats.avg || 0 }, related };
        const content = detailPage(ctx);
        ctx.meta = { title: book.title, description: book.description, current: 'search', wide: true };
        return content;
      },
    },

    // checkout ----------------------
    {
      method: 'POST',
      path: '/books/:id/checkout',
      handler: async (ctx) => {
        const bookId = Number(ctx.params.id);
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
        if (!book) return { notFound: true };
        if (!ctx.user) {
          return { redirect: `/login?next=${encodeURIComponent(`/books/${bookId}`)}`, flash: 'Sign in to check out a volume.' };
        }

        const copyId = Number(ctx.form.copy_id);
        const copy = db.prepare(`SELECT c.*, l.name AS location_name FROM copies c JOIN locations l ON l.id = c.location_id WHERE c.id = ? AND c.book_id = ?`).get(copyId, bookId);
        if (!copy) return { redirect: `/books/${bookId}`, flash: 'That copy is no longer in the collection.' };

        const now = new Date().toISOString();
        const free = isFreeCopy(copyId, now);
        if (!free) return { redirect: `/books/${bookId}`, flash: 'That copy is no longer available.' };

        const openLoans = db.prepare(`SELECT COUNT(*) AS n FROM loans WHERE user_id = ? AND returned_at IS NULL`).get(ctx.user.id).n;
        if (openLoans >= MAX_ACTIVE_LOANS) {
          return { redirect: `/books/${bookId}`, flash: `You already have ${MAX_ACTIVE_LOANS} volumes on loan. Return one first.` };
        }

        const nowD = new Date();
        const due = new Date(nowD.getTime() + LOAN_DAYS * DAY_MS);
        db.exec('BEGIN');
        db.prepare(`INSERT INTO loans (copy_id, user_id, checked_out_at, due_at, renewed_count, created_at) VALUES (?, ?, ?, ?, 0, ?)`).run(copy.id, ctx.user.id, now, due.toISOString(), now);
        db.prepare(`UPDATE copies SET status = 'checked_out' WHERE id = ?`).run(copy.id);
        db.exec('COMMIT');

        return { redirect: '/account', flash: `“${truncate(book.title, 60)}” is now on your shelf. Due ${due.toLocaleDateString('en-GB', { month: 'short', day: 'numeric', year: 'numeric' })}.` };
      },
    },

    // reserve ----------------------
    {
      method: 'POST',
      path: '/books/:id/reserve',
      handler: async (ctx) => {
        const bookId = Number(ctx.params.id);
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
        if (!book) return { notFound: true };
        if (!ctx.user) {
          return { redirect: `/login?next=${encodeURIComponent(`/books/${bookId}`)}`, flash: 'Sign in to join a queue.' };
        }

        const copyId = Number(ctx.form.copy_id);
        const copy = db.prepare('SELECT * FROM copies WHERE id = ? AND book_id = ?').get(copyId, bookId);
        if (!copy) return { redirect: `/books/${bookId}`, flash: 'That copy is no longer in the collection.' };

        const now = new Date().toISOString();
        const free = isFreeCopy(copyId, now);
        if (free) return { redirect: `/books/${bookId}`, flash: 'That copy is available — check it out instead.' };

        const existing = db.prepare(`SELECT id FROM reservations WHERE copy_id = ? AND user_id = ? AND status IN ('queued','ready')`).get(copyId, ctx.user.id);
        if (existing) return { redirect: `/books/${bookId}`, flash: 'You already have a reservation for this copy.' };

        db.prepare(`INSERT INTO reservations (copy_id, user_id, status, created_at) VALUES (?, ?, 'queued', ?)`).run(copyId, ctx.user.id, now);
        return { redirect: `/books/${bookId}`, flash: 'You’re in the queue.' };
      },
    },

    // claim ----------------------
    {
      method: 'POST',
      path: '/reservations/:id/claim',
      handler: async (ctx) => {
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent(`/reservations/${ctx.params.id}/claim`)}`, flash: 'Sign in to claim a reservation.' };

        const r = db.prepare(`
          SELECT r.*, c.book_id FROM reservations r JOIN copies c ON c.id = r.copy_id
          WHERE r.id = ?
        `).get(Number(ctx.params.id));
        if (!r) return { notFound: true };
        if (r.user_id !== ctx.user.id) return { redirect: '/account', flash: 'That reservation isn’t yours.' };
        if (r.status !== 'ready') return { redirect: '/account', flash: 'That reservation is no longer ready.' };

        const now = new Date().toISOString();
        if (r.expires_at < now) return { redirect: '/account', flash: 'That reservation has expired.' };

        const openLoans = db.prepare(`SELECT COUNT(*) AS n FROM loans WHERE user_id = ? AND returned_at IS NULL`).get(ctx.user.id).n;
        if (openLoans >= MAX_ACTIVE_LOANS) return { redirect: '/account', flash: `You already have ${MAX_ACTIVE_LOANS} volumes on loan. Return one first.` };

        const copy = db.prepare(`SELECT * FROM copies WHERE id = ?`).get(r.copy_id);
        const nowD = new Date();
        const due = new Date(nowD.getTime() + LOAN_DAYS * DAY_MS);

        db.exec('BEGIN');
        db.prepare(`INSERT INTO loans (copy_id, user_id, checked_out_at, due_at, renewed_count, created_at) VALUES (?, ?, ?, ?, 0, ?)`).run(copy.id, ctx.user.id, now, due.toISOString(), now);
        db.prepare(`UPDATE copies SET status = 'checked_out' WHERE id = ?`).run(copy.id);
        db.prepare(`UPDATE reservations SET status = 'fulfilled' WHERE id = ?`).run(r.id);
        advanceQueue(db, copy.id, now);
        db.exec('COMMIT');

        return { redirect: '/account', flash: 'Claimed — now on your shelf. Enjoy it.' };
      },
    },

    // cancel reservation ----------------------
    {
      method: 'POST',
      path: '/reservations/:id/cancel',
      handler: async (ctx) => {
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent(`/reservations/${ctx.params.id}/cancel`)}`, flash: 'Sign in to cancel a reservation.' };
        const r = db.prepare('SELECT * FROM reservations WHERE id = ?').get(Number(ctx.params.id));
        if (!r) return { notFound: true };
        if (r.user_id !== ctx.user.id) return { redirect: '/account', flash: 'That reservation isn’t yours.' };
        if (r.status !== 'queued' && r.status !== 'ready') return { redirect: '/account', flash: 'That reservation is already closed.' };

        const wasReady = r.status === 'ready';
        db.prepare(`UPDATE reservations SET status = 'cancelled' WHERE id = ?`).run(r.id);
        if (wasReady) advanceQueue(db, r.copy_id, new Date().toISOString());

        return { redirect: '/account', flash: 'Reservation cancelled.' };
      },
    },

    // return loan ----------------------
    {
      method: 'POST',
      path: '/account/loans/:id/return',
      handler: async (ctx) => {
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent('/account')}`, flash: 'Sign in.' };
        const loan = db.prepare(`
          SELECT l.*, c.id AS copy_id FROM loans l JOIN copies c ON c.id = l.copy_id
          WHERE l.id = ? AND l.user_id = ? AND l.returned_at IS NULL
        `).get(Number(ctx.params.id), ctx.user.id);
        if (!loan) return { redirect: '/account', flash: 'That loan is already returned — or doesn’t exist.' };

        const now = new Date().toISOString();
        db.exec('BEGIN');
        db.prepare(`UPDATE loans SET returned_at = ? WHERE id = ?`).run(now, loan.id);
        db.prepare(`UPDATE copies SET status = 'in_library' WHERE id = ?`).run(loan.copy_id);
        advanceQueue(db, loan.copy_id, now);
        db.exec('COMMIT');

        return { redirect: '/account', flash: 'Returned. The shelf is back in order.' };
      },
    },

    // renew loan ----------------------
    {
      method: 'POST',
      path: '/account/loans/:id/renew',
      handler: async (ctx) => {
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent('/account')}`, flash: 'Sign in.' };
        const loan = db.prepare(`
          SELECT l.*, c.id AS copy_id FROM loans l JOIN copies c ON c.id = l.copy_id
          WHERE l.id = ? AND l.user_id = ? AND l.returned_at IS NULL
        `).get(Number(ctx.params.id), ctx.user.id);
        if (!loan) return { redirect: '/account', flash: 'That loan is already closed.' };
        if (loan.renewed_count >= 1) return { redirect: '/account', flash: 'This volume has already been renewed once.' };

        const waiting = activeReservationCount(loan.copy_id);
        if (waiting > 0) return { redirect: '/account', flash: 'A reader is waiting for this copy — renewal blocked.' };

        const now = new Date();
        const due = new Date(now.getTime() + LOAN_DAYS * DAY_MS);
        db.prepare(`UPDATE loans SET due_at = ?, renewed_count = renewed_count + 1 WHERE id = ?`).run(due.toISOString(), loan.id);

        return { redirect: '/account', flash: 'Extended by 14 days.' };
      },
    },

    // account ----------------------
    {
      method: 'GET',
      path: '/account',
      handler: async (ctx) => {
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent('/account')}`, flash: 'Sign in to see your account.' };
        const now = new Date().toISOString();

        const loans = db.prepare(`
          SELECT l.*, b.title, b.author, b.id AS book_id,
            loc.name AS location_name, c.barcode,
            (SELECT COUNT(*) FROM reservations r2 WHERE r2.copy_id = l.copy_id AND r2.status IN ('queued','ready')) AS has_queue
          FROM loans l
          JOIN copies c ON c.id = l.copy_id
          JOIN books b ON b.id = c.book_id
          JOIN locations loc ON loc.id = c.location_id
          WHERE l.user_id = ? AND l.returned_at IS NULL
          ORDER BY l.due_at ASC
        `).all(ctx.user.id);

        const reservations = db.prepare(`
          SELECT r.*, b.title, b.author, b.id AS book_id,
            c.barcode, loc.name AS location_name,
            (SELECT COUNT(*) FROM reservations qq WHERE qq.copy_id = r.copy_id AND qq.status = 'queued' AND (qq.created_at < r.created_at OR (qq.created_at = r.created_at AND qq.id < r.id))) AS ahead_count
          FROM reservations r
          JOIN copies c ON c.id = r.copy_id
          JOIN books b ON b.id = c.book_id
          JOIN locations loc ON loc.id = c.location_id
          WHERE r.user_id = ?
          ORDER BY CASE r.status WHEN 'ready' THEN 0 WHEN 'queued' THEN 1 WHEN 'fulfilled' THEN 2 ELSE 3 END, r.created_at DESC
        `).all(ctx.user.id).map((r) => ({ ...r, queue_position: r.ahead_count + 1 }));

        const reviews = db.prepare(`
          SELECT r.*, b.title, b.author, b.id AS book_id
          FROM reviews r JOIN books b ON b.id = r.book_id
          WHERE r.user_id = ?
          ORDER BY r.updated_at DESC
        `).all(ctx.user.id);

        ctx.account = { loans, reservations, reviews };
        const content = accountPage(ctx);
        ctx.meta = { title: 'Account', current: 'account' };
        return content;
      },
    },

    // review ----------------------
    {
      method: 'POST',
      path: '/books/:id/review',
      handler: async (ctx) => {
        const bookId = Number(ctx.params.id);
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
        if (!book) return { notFound: true };
        if (!ctx.user) return { redirect: `/login?next=${encodeURIComponent(`/books/${bookId}`)}`, flash: 'Sign in to leave a review.' };

        const form = ctx.form;
        const rating = Number(form.rating);
        const comment = (form.comment || '').trim().slice(0, 1000);

        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          return { redirect: `/books/${bookId}`, flash: 'Please choose a rating from 1 to 5.' };
        }

        const now = new Date().toISOString();
        const existing = db.prepare(`SELECT id FROM reviews WHERE book_id = ? AND user_id = ?`).get(bookId, ctx.user.id);
        if (existing) {
          db.prepare(`UPDATE reviews SET rating = ?, comment = ?, updated_at = ? WHERE book_id = ? AND user_id = ?`).run(rating, comment, now, bookId, ctx.user.id);
        } else {
          db.prepare(`INSERT INTO reviews (book_id, user_id, rating, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).run(bookId, ctx.user.id, rating, comment, now, now);
        }

        return { redirect: `/books/${bookId}#reviews`, flash: 'Review saved.' };
      },
    },

    // login ----------------------
    {
      method: 'GET',
      path: '/login',
      handler: async (ctx) => {
        const next = sanitizeNext(ctx.query.get('next') || '');
        const content = loginPage({ ...ctx, next });
        ctx.meta = { title: 'Sign in', current: 'home' };
        return content;
      },
    },
    {
      method: 'POST',
      path: '/login',
      handler: async (ctx) => {
        const form = ctx.form;
        const email = (form.email || '').trim().toLowerCase();
        const password = form.password || '';
        const next = sanitizeNext(form.next || '') || '/account';

        if (!email || !password) {
          const content = loginPage({ ...ctx, errors: { email: 'Email and password are required.' }, next: sanitizeNext(form.next || '') });
          ctx.meta = { title: 'Sign in', current: 'home' };
          ctx.status = 422;
          return content;
        }

        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user || !verifyPassword(password, user.password_hash)) {
          const content = loginPage({ ...ctx, errors: { email: 'That email and password don’t match.' }, next: sanitizeNext(form.next || '') });
          ctx.meta = { title: 'Sign in', current: 'home' };
          ctx.status = 403;
          return content;
        }

        const token = newToken(32);
        const now = new Date();
        const expires = new Date(now.getTime() + 30 * DAY_MS);
        db.prepare(`INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`).run(hashToken(token), user.id, now.toISOString(), expires.toISOString());

        return {
          redirect: next,
          flash: 'Welcome back.',
          sidCookie: sessionCookie(token),
          csrfCookie: csrfCookie(newToken(16)),
        };
      },
    },

    // register ----------------------
    {
      method: 'GET',
      path: '/register',
      handler: async (ctx) => {
        const next = sanitizeNext(ctx.query.get('next') || '');
        const content = registerPage({ ...ctx, next });
        ctx.meta = { title: 'Register', current: 'home' };
        return content;
      },
    },
    {
      method: 'POST',
      path: '/register',
      handler: async (ctx) => {
        const form = ctx.form;
        const next = sanitizeNext(form.next || '');
        const display_name = (form.display_name || '').trim();
        const username = (form.username || '').trim();
        const email = (form.email || '').trim().toLowerCase();
        const password = form.password || '';

        const errors = {};
        if (display_name.length < 2 || display_name.length > 60) errors.display_name = 'A display name between 2 and 60 characters is required.';
        if (username.length < 3 || username.length > 30 || !/^[a-zA-Z0-9._-]+$/.test(username)) errors.username = 'Username: 3–30 characters — letters, numbers, dot, hyphen, underscore.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'A valid email is required.';
        if (password.length < 8) errors.password = 'Password must be at least 8 characters.';

        if (Object.keys(errors).length === 0) {
          const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
          if (existing) errors.username = 'That username or email is already taken.';
        }

        if (Object.keys(errors).length > 0) {
          const content = registerPage({ ...ctx, errors, next });
          ctx.meta = { title: 'Register', current: 'home' };
          ctx.status = 422;
          return content;
        }

        const now = new Date().toISOString();
        const password_hash = hashPassword(password);
        const r = db.prepare(`INSERT INTO users (username, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)`).run(username, email, password_hash, display_name, now);
        const userId = Number(r.lastInsertRowid);

        const token = newToken(32);
        const expires = new Date(Date.now() + 30 * DAY_MS);
        db.prepare(`INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`).run(hashToken(token), userId, now, expires.toISOString());

        return {
          redirect: next || '/account',
          flash: 'Welcome to the collection.',
          sidCookie: sessionCookie(token),
          csrfCookie: csrfCookie(newToken(16)),
        };
      },
    },

    // logout ----------------------
    {
      method: 'POST',
      path: '/logout',
      handler: async (ctx) => {
        if (ctx.user) {
          const cookies = parseCookies(ctx.req.headers.cookie || '');
          if (cookies.sid) db.prepare(`DELETE FROM sessions WHERE token = ?`).run(hashToken(cookies.sid));
        }
        return {
          redirect: '/',
          flash: 'Signed out.',
          clearCookies: ['sid', 'csrf', 'flash'],
        };
      },
    },
  ];

  // ---------- router ----------

  async function handleRequest(req, res) {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = url.pathname;

      sweepReservations(db, new Date().toISOString());

      const cookies = parseCookies(req.headers.cookie || '');
      const user = getUserIdFromSession(db, cookies.sid);
      const flash = cookies.flash || null;
      let csrfToken = cookies.csrf || newToken(16);

      const ctx = {
        req,
        res,
        db,
        url,
        path,
        query: url.searchParams,
        user,
        flash,
        csrf: csrfToken,
        errors: {},
        form: null,
        meta: { title: 'The Athenaeum', current: 'home' },
        status: 200,
        done: false,
      };

      if (req.method === 'POST') {
        const form = await parseForm(req);
        ctx.form = form;

        const supplied = form._csrf || '';
        const expected = ctx.csrf || '';
        const a = Buffer.from(String(supplied));
        const b = Buffer.from(String(expected));
        const ok = a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
        if (!ok) {
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(layout({
            title: 'Forbidden',
            body: '<div class="empty-state"><h1 class="empty-title">Forbidden</h1><p class="muted">Invalid form submission. Please reload the page and try again.</p></div>',
            user: null, current: 'home', flash: null, csrf: ctx.csrf,
          }));
          return;
        }
      }

      // match route
      const route = routes.find((r) => {
        if (r.method !== req.method) return false;
        const m = path.match(makeRegex(r.path));
        if (!m) return false;
        ctx.params = captureParams(r.path, m);
        return true;
      });

      if (!route) {
        const content = notFoundPage(ctx);
        ctx.meta = { title: 'Not found', current: 'search' };
        ctx.status = 404;
        ctx.notFound = true;
        const body = layout({ title: ctx.meta.title, description: '', user, current: ctx.meta.current, flash: cookies.flash || null, csrf: csrfToken, body: content });
        const h = { 'Content-Type': 'text/html; charset=utf-8' };
        const sc = [];
        if (!cookies.csrf) sc.push(csrfCookie(csrfToken));
        if (cookies.flash) sc.push(`flash=; Path=/; SameSite=Lax; Max-Age=0`);
        if (sc.length) h['Set-Cookie'] = sc;
        res.writeHead(404, h);
        res.end(body);
        return;
      }

      const result = await route.handler(ctx);

      if (ctx.done) return;

      if (result && result.notFound) {
        const content = notFoundPage(ctx);
        ctx.meta = { title: 'Not found', current: 'search' };
        ctx.status = 404;
        const body = layout({ title: 'Not found', description: '', user, current: ctx.meta.current, flash: cookies.flash || null, csrf: csrfToken, body: content });
        const h = { 'Content-Type': 'text/html; charset=utf-8' };
        const sc = [];
        if (!cookies.csrf) sc.push(csrfCookie(csrfToken));
        if (cookies.flash) sc.push(`flash=; Path=/; SameSite=Lax; Max-Age=0`);
        if (sc.length) h['Set-Cookie'] = sc;
        res.writeHead(404, h);
        res.end(body);
        return;
      }

      if (result && result.redirect) {
        const headers = { Location: result.redirect };
        const setCookies = [];
        if (result.flash) setCookies.push(flashCookie(result.flash));
        else if (cookies.flash) setCookies.push(`flash=; Path=/; SameSite=Lax; Max-Age=0`);
        if (result.sidCookie) setCookies.push(result.sidCookie);
        if (result.csrfCookie) setCookies.push(result.csrfCookie);
        if (result.clearCookies) for (const name of result.clearCookies) setCookies.push(clearCookie(name));
        if (setCookies.length) headers['Set-Cookie'] = setCookies;
        res.writeHead(302, headers);
        res.end();
        return;
      }

      const status = ctx.status || 200;
      const body = layout({
        title: ctx.meta.title,
        description: ctx.meta.description || '',
        user,
        current: ctx.meta.current,
        flash: ctx.flash,
        csrf: ctx.csrf,
        body: result,
        wide: ctx.meta.wide === true,
      });

      const headers = { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
      const setCookies = [];
      if (!cookies.csrf) setCookies.push(csrfCookie(csrfToken));
      if (cookies.flash) setCookies.push(`flash=; Path=/; SameSite=Lax; Max-Age=0`);
      if (setCookies.length) headers['Set-Cookie'] = setCookies;

      res.writeHead(status, headers);
      res.end(body);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(layout({ title: 'Error', body: '<div class="empty-state"><h1 class="empty-title">Something went wrong</h1><p class="muted">Please try again in a moment.</p></div>', user: null, current: 'home', flash: null, csrf: null }));
      }
    }
  }

  const server = http.createServer(handleRequest);
  return { server, db };
}
