// The HTTP surface: the contract in contract/openapi.json, implemented.
//
// Handlers translate between JSON and src/library.js, which owns every rule
// about what a reservation may do next. Static files under public/ are the
// client, which talks to this API and to nothing else.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from './library.js';
import { openDatabase } from './db.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = resolve(HERE, '..', 'public');
const PORT = Number(process.env.PORT) || 4173;
const DB_PATH = process.env.LIBRARY_DB || resolve(HERE, '..', 'data', 'library.db');
const SESSION_COOKIE = 'vellum_session';

const db = openDatabase(DB_PATH);
L.sweepSessions(db);
L.expireHolds(db);

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
};

// ---------------------------------------------------------------------------
// Responses and error documents
//
// Errors are RFC 9457 problem details, as the contract declares. `type` names
// the canonical code, so a client can branch on it as well as on the status.

const PROBLEM = {
  INVALID_ARGUMENT: [400, 'invalid-argument', 'Invalid argument'],
  NOT_FOUND: [404, 'not-found', 'Not found'],
  ALREADY_EXISTS: [409, 'already-exists', 'Already exists'],
  FAILED_PRECONDITION: [400, 'failed-precondition', 'Failed precondition'],
  UNAUTHENTICATED: [401, 'unauthenticated', 'Sign in required'],
  INTERNAL: [500, 'internal', 'Something went wrong'],
};

function send(res, status, body, type = 'application/json') {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function problem(res, code, detail) {
  const [status, slug, title] = PROBLEM[code] ?? PROBLEM.INTERNAL;
  send(res, status, { type: `/problems/${slug}`, title, status, detail }, 'application/problem+json');
}

// ---------------------------------------------------------------------------
// Requests

class RequestError extends Error {}

const readBody = (req) => new Promise((done, fail) => {
  const limit = 64 * 1024;
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > limit) {
      fail(new L.LibraryError('INVALID_ARGUMENT', 'The request body is larger than 64 KB.'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (chunks.length === 0) return done({});
    if (!String(req.headers['content-type'] ?? '').toLowerCase().includes('json')) {
      return fail(new L.LibraryError('INVALID_ARGUMENT', 'Send the request body as application/json.'));
    }
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return fail(new L.LibraryError('INVALID_ARGUMENT', 'The request body must be a JSON object.'));
      }
      done(parsed);
    } catch {
      fail(new L.LibraryError('INVALID_ARGUMENT', 'The request body is not valid JSON.'));
    }
  });
  req.on('error', fail);
});

const cookies = (req) => {
  const out = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
};

const sessionCookie = (token, expires) =>
  `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}`;

const CLEAR_COOKIE = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

// Sign-in is throttled per address so a password cannot be guessed quickly,
// and only failed attempts count: a member who mistypes once is not punished
// for the rest of the minute. Sign-up has a looser cap, which only stops a
// script from filling the members table.
const failures = new Map();
const signUps = new Map();
const FAIL_PER_MINUTE = 10;
const SIGNUPS_PER_HOUR = 40;
const MINUTE = 60_000;

function count(map, key, limit, window) {
  const at = Date.now();
  const entry = map.get(key);
  const next = !entry || at - entry.start > window ? { start: at, n: 0 } : entry;
  next.n += 1;
  map.set(key, next);
  if (map.size > 5000) map.clear();
  return next.n <= limit;
}

const allowSignIn = (ip) => {
  const entry = failures.get(ip);
  if (!entry) return true;
  if (Date.now() - entry.start > MINUTE) { failures.delete(ip); return true; }
  return entry.n < FAIL_PER_MINUTE;
};
const noteFailure = (ip) => count(failures, ip, FAIL_PER_MINUTE, MINUTE);
const allowSignUp = (ip) => count(signUps, ip, SIGNUPS_PER_HOUR, 60 * MINUTE);

const intParam = (value, name) => {
  if (value == null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new L.LibraryError('INVALID_ARGUMENT', `${name} must be a whole number.`);
  return n;
};

const oneOf = (value, allowed, name) => {
  if (value == null || value === '') return undefined;
  if (!allowed.includes(value)) {
    throw new L.LibraryError('INVALID_ARGUMENT', `${name} must be one of ${allowed.join(', ')}.`);
  }
  return value;
};

const flag = (value) => value === 'true' || value === '1';

// ---------------------------------------------------------------------------
// Routing

const routes = [];
const route = (method, pattern, handler, { auth = false } = {}) => {
  routes.push({ method, segments: pattern.split('/').filter(Boolean), handler, auth });
};

function match(method, pathname) {
  let parts;
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  for (const r of routes) {
    if (r.method !== method || r.segments.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i += 1) {
      const pattern = r.segments[i];
      if (pattern.startsWith(':')) params[pattern.slice(1)] = parts[i];
      else if (pattern !== parts[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

// A collection response is a page: items plus the links the contract declares.
function pageBody(items, next, path, query) {
  const self = new URLSearchParams();
  for (const [key, value] of query) if (key !== 'cursor') self.append(key, value);
  const link = (cursor) => {
    const params = new URLSearchParams(self);
    if (cursor) params.set('cursor', cursor);
    const qs = params.toString();
    return `${path}${qs ? `?${qs}` : ''}`;
  };
  const body = { self: link(), first: link(), items };
  if (next) body.next = link(next);
  return body;
}

// ---------------------------------------------------------------------------
// Catalog

route('GET', '/books', ({ query }) => {
  const args = {
    title: query.get('title') ?? undefined,
    author: query.get('author') ?? undefined,
    year: intParam(query.get('year'), 'year'),
    genre: oneOf(query.get('genre'), L.GENRES, 'genre'),
    locationId: query.get('location_id') ?? undefined,
    sort: oneOf(query.get('sort'), L.LIST_SORTS, 'sort'),
    limit: intParam(query.get('limit'), 'limit'),
    cursor: query.get('cursor') ?? undefined,
  };
  const result = L.listBooks(db, args);
  return { body: pageBody(result.items, result.next, '/books', query) };
});

route('GET', '/books/search', ({ query }) => {
  const result = L.searchBooks(db, {
    text: query.get('text') ?? '',
    genre: oneOf(query.get('genre'), L.GENRES, 'genre'),
    locationId: query.get('location_id') ?? undefined,
    availableOnly: flag(query.get('available_only')),
    sort: oneOf(query.get('sort'), L.SEARCH_SORTS, 'sort'),
    limit: intParam(query.get('limit'), 'limit'),
    cursor: query.get('cursor') ?? undefined,
  });
  return { body: { items: result.items, next: result.next ?? undefined } };
});

route('GET', '/books/:bookId', ({ params }) => ({ body: L.getBook(db, params.bookId) }));

route('GET', '/locations', () => ({ body: { items: L.listLocations(db) } }));

route('GET', '/locations/:locationId', ({ params }) => ({ body: L.getLocation(db, params.locationId) }));

// ---------------------------------------------------------------------------
// Accounts

// The contract returns a Member, which never includes the password or its hash.
const publicMember = (row) => ({
  id: row.id,
  display_name: row.display_name,
  email: row.email,
  joined_at: row.joined_at,
  create_time: row.created_at,
  update_time: row.updated_at,
});

const signInAs = (res, member) => {
  const session = L.startSession(db, member.id);
  res.setHeader('set-cookie', sessionCookie(session.token, session.expires));
  return publicMember(member);
};

route('POST', '/members', async ({ req, res, ip }) => {
  if (!allowSignUp(ip)) throw new L.LibraryError('FAILED_PRECONDITION', 'Too many new accounts from this address. Try again later.');
  const body = await readBody(req);
  const member = L.join(db, {
    displayName: body.display_name ?? body.displayName,
    email: body.email,
    password: body.password,
  });
  return { status: 201, body: signInAs(res, member), headers: { location: `/members/${member.id}` } };
});

route('POST', '/members/sign-in', async ({ req, res, ip }) => {
  if (!allowSignIn(ip)) throw new L.LibraryError('FAILED_PRECONDITION', 'Too many sign-in attempts. Wait a minute and try again.');
  const body = await readBody(req);
  let member;
  try {
    member = L.signIn(db, { email: body.email, password: body.password });
  } catch (err) {
    if (err instanceof L.LibraryError) noteFailure(ip);
    throw err;
  }
  return { body: signInAs(res, member) };
});

route('POST', '/members/sign-out', ({ req, res }) => {
  L.endSession(db, cookies(req)[SESSION_COOKIE]);
  res.setHeader('set-cookie', CLEAR_COOKIE);
  return { body: { signed_out: true } };
});

route('GET', '/members/me', ({ member }) => ({ body: publicMember(member) }), { auth: true });

// ---------------------------------------------------------------------------
// Reservations

route('GET', '/reservations/mine', ({ query, member }) => {
  const result = L.listReservations(db, member.id, {
    status: oneOf(query.get('status'), L.STATUSES, 'status'),
    limit: intParam(query.get('limit'), 'limit'),
    cursor: query.get('cursor') ?? undefined,
  });
  return { body: { items: result.items, next: result.next ?? undefined } };
}, { auth: true });

route('POST', '/reservations', async ({ req, member }) => {
  const body = await readBody(req);
  const reservation = L.reserve(db, member.id, { bookId: body.book_id ?? body.bookId });
  return { status: 201, body: reservation, headers: { location: `/reservations/${reservation.id}` } };
}, { auth: true });

// A reservation id of the wrong shape is a request error, not a lookup miss,
// so a stale link says what is wrong instead of "not found".
route('GET', '/reservations/:reservationId', ({ params, member }) => {
  if (!/^rs_[0-9]{6}$/.test(params.reservationId)) {
    throw new L.LibraryError('INVALID_ARGUMENT', 'That is not a reservation id.');
  }
  return { body: L.memberReservation(db, member.id, params.reservationId) };
}, { auth: true });

route('POST', '/reservations/:reservationId/collect', ({ params, member }) => ({
  body: L.collect(db, member.id, params.reservationId),
}), { auth: true });

route('POST', '/reservations/:reservationId/renew', ({ params, member }) => ({
  body: L.renew(db, member.id, params.reservationId),
}), { auth: true });

route('POST', '/reservations/:reservationId/return', ({ params, member }) => ({
  body: L.returnLoan(db, member.id, params.reservationId),
}), { auth: true });

route('POST', '/reservations/:reservationId/cancel', ({ params, member }) => ({
  body: L.cancel(db, member.id, params.reservationId),
}), { auth: true });

// ---------------------------------------------------------------------------
// Reviews

route('GET', '/reviews', ({ query }) => {
  const result = L.listReviews(db, {
    bookId: query.get('book_id') ?? undefined,
    rating: intParam(query.get('rating'), 'rating'),
    limit: intParam(query.get('limit'), 'limit'),
    cursor: query.get('cursor') ?? undefined,
  });
  return { body: pageBody(result.items, result.next, '/reviews', query) };
});

route('GET', '/reviews/:reviewId', ({ params }) => ({ body: L.getReview(db, params.reviewId) }));

route('POST', '/reviews', async ({ req, member }) => {
  const body = await readBody(req);
  const review = L.createReview(db, member.id, {
    bookId: body.book_id ?? body.bookId,
    rating: body.rating,
    body: body.body,
  });
  return { status: 201, body: review, headers: { location: `/reviews/${review.id}` } };
}, { auth: true });

route('PATCH', '/reviews/:reviewId', async ({ params, req, member }) => {
  const body = await readBody(req);
  return { body: L.updateReview(db, member.id, params.reviewId, { rating: body.rating, body: body.body }) };
}, { auth: true });

route('DELETE', '/reviews/:reviewId', ({ params, member }) => {
  L.deleteReview(db, member.id, params.reviewId);
  return { status: 204 };
}, { auth: true });

// ---------------------------------------------------------------------------
// Static files

async function serveStatic(req, res, pathname) {
  const relative = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC, relative === '/' || relative === '\\' ? 'index.html' : relative);
  if (!file.startsWith(PUBLIC)) return send(res, 403, { detail: 'Forbidden' }, 'application/problem+json');
  let info;
  try {
    info = await stat(file);
  } catch {
    // The client routes on the hash, so any unknown path is the shell.
    return serveStatic(req, res, '/index.html');
  }
  if (info.isDirectory()) return serveStatic(req, res, `${pathname.replace(/\/$/, '')}/index.html`);
  const body = await readFile(file);
  const etag = `"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag });
    return res.end();
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'content-length': body.length,
    etag,
    'cache-control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------------------------------------------------------------------------
// Dispatch

const IP = (req) => req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'local';

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (!pathname.startsWith('/books') && !pathname.startsWith('/members')
      && !pathname.startsWith('/reservations') && !pathname.startsWith('/reviews')
      && !pathname.startsWith('/locations')) {
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    return problem(res, 'NOT_FOUND', 'No such endpoint.');
  }

  const found = match(req.method, pathname);
  if (!found) {
    // A path that exists for another method is a 404 for this one, as OpenAPI
    // describes: the operation is simply not part of the contract.
    return problem(res, 'NOT_FOUND', 'No such endpoint.');
  }

  const { route: r, params } = found;
  const query = url.searchParams;
  let member = null;
  if (r.auth) {
    member = L.memberForToken(db, cookies(req)[SESSION_COOKIE]);
    if (!member) return problem(res, 'UNAUTHENTICATED', 'Sign in to continue.');
  }

  try {
    const out = await r.handler({ req, res, params, query, member, ip: IP(req) });
    if (res.headersSent) return;
    if (out.status === 204) {
      res.writeHead(204);
      return res.end();
    }
    for (const [name, value] of Object.entries(out.headers ?? {})) res.setHeader(name, value);
    return send(res, out.status ?? 200, out.body);
  } catch (err) {
    if (err instanceof L.LibraryError) return problem(res, err.code, err.message);
    if (err instanceof RequestError) return problem(res, 'INVALID_ARGUMENT', err.message);
    process.stderr.write(`${err.stack ?? err}\n`);
    return problem(res, 'INTERNAL', 'The library could not complete that request.');
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    process.stderr.write(`${err.stack ?? err}\n`);
    if (!res.headersSent) problem(res, 'INTERNAL', 'The library could not complete that request.');
    else res.end();
  });
});

// Holds expire on a timer as well as on read, so a copy held overnight reaches
// the next member without anyone having to open the page.
const sweep = setInterval(() => L.expireHolds(db), 60_000);
sweep.unref();

server.listen(PORT, () => {
  process.stdout.write(`Vellum is open at http://localhost:${PORT}\n`);
});

const stop = () => {
  server.close(() => {
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
