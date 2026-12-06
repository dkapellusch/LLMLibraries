// The HTTP surface, driven by the generated contract.
//
// contract/openapi.json decides which requests exist and what their input may
// be (src/contract.js). This file only says what each operation does: it names
// the library function that implements the operation, and nothing about paths,
// parameters, or validation lives here.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from './library.js';
import { openDatabase } from './db.js';
import { match, validate, Invalid, operations } from './contract.js';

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
// Responses and errors

// RFC 9457 problem details. The canonical code is in `type`, as the contract
// declares for every documented error.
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
    if (chunks.length === 0) return done(undefined);
    try {
      done(JSON.parse(Buffer.concat(chunks).toString('utf8')));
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

// Sign-in is throttled per address, and only failures count: a member who
// mistypes once is not locked out for the rest of the minute.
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

// ---------------------------------------------------------------------------
// Handlers: one entry per operation in the contract, named by operationId.
//
// Each receives the validated request and returns { status?, body, headers? }.
// A handler never parses a query string or checks a type; the contract did.

// The library returns a Member already in the contract's shape; the handlers
// pass it through unchanged.

// A collection page: items and the links the contract declares for a list.
function page(items, next, op, query) {
  const self = new URLSearchParams([...query].filter(([k]) => k !== 'cursor'));
  const link = (cursor) => {
    const params = new URLSearchParams(self);
    if (cursor) params.set('cursor', cursor);
    return `${op.path}${params.toString() ? `?${params}` : ''}`;
  };
  return { self: link(), first: link(), items, ...(next ? { next: link(next) } : {}) };
}

const drafts = {
  // --- catalog ------------------------------------------------------------

  listLocations: ({ args, query }, op) => {
    const result = L.listLocations(db, args);
    return { body: page(result.items, result.next, op, query) };
  },

  getLocation: ({ path }) => ({ body: L.getLocation(db, path['location-id']) }),

  listBooks: ({ args, query }, op) => {
    const result = L.listBooks(db, args);
    return { body: page(result.items, result.next, op, query) };
  },

  // The batch get @resource(get: MANY) generates: ids is a list parameter.
  batchGetBooks: ({ args }) => ({ body: { items: L.getBooks(db, args.ids) } }),

  searchBooks: ({ args }) => {
    const result = L.searchBooks(db, args);
    return { body: { items: result.items, ...(result.next ? { next: result.next } : {}) } };
  },

  // @expandable on a book's branch: ?embed=(location) sends the whole branch
  // instead of the id-and-name subset.
  getBook: ({ path, args }) => {
    const book = L.getBook(db, path['book-id']);
    if (String(args.embed ?? '').includes('location')) {
      return { body: { ...book, location: L.getLocation(db, book.location.id) } };
    }
    return { body: book };
  },

  // --- accounts -----------------------------------------------------------

  joinMembers: ({ input, res, ip }) => {
    if (!count(signUps, ip, SIGNUPS_PER_HOUR, 60 * MINUTE)) {
      throw new L.LibraryError('FAILED_PRECONDITION', 'Too many new accounts from this address. Try again later.');
    }
    const member = L.join(db, input);
    const session = L.startSession(db, member.id);
    res.setHeader('set-cookie', sessionCookie(session.token, session.expires));
    return { body: member };
  },

  signInMembers: ({ input, res, ip }) => {
    if (!allowSignIn(ip)) {
      throw new L.LibraryError('FAILED_PRECONDITION', 'Too many sign-in attempts. Wait a minute and try again.');
    }
    let member;
    try {
      member = L.signIn(db, input);
    } catch (err) {
      if (err instanceof L.LibraryError) count(failures, ip, FAIL_PER_MINUTE, MINUTE);
      throw err;
    }
    const session = L.startSession(db, member.id);
    res.setHeader('set-cookie', sessionCookie(session.token, session.expires));
    return { body: member };
  },

  signOutMembers: ({ req, res }) => {
    L.endSession(db, cookies(req)[SESSION_COOKIE]);
    res.setHeader('set-cookie', CLEAR_COOKIE);
    return { body: { value: true } };
  },

  meMembers: ({ member }) => ({ body: member }),

  // --- reservations -------------------------------------------------------

  createReservation: ({ input, member }) => {
    const reservation = L.reserve(db, member.id, input);
    return { status: 201, body: reservation, headers: { location: `/reservations/${reservation.id}` } };
  },

  mineReservations: ({ args, member }) => ({ body: { items: L.listReservations(db, member.id, args) } }),

  getReservation: ({ path, member }) => ({ body: L.memberReservation(db, member.id, path['reservation-id']) }),

  collectReservation: ({ path, member }) => ({ body: L.collect(db, member.id, path['reservation-id']) }),
  renewReservation: ({ path, member }) => ({ body: L.renew(db, member.id, path['reservation-id']) }),
  returnReservation: ({ path, member }) => ({ body: L.returnLoan(db, member.id, path['reservation-id']) }),
  cancelReservation: ({ path, member }) => ({ body: L.cancel(db, member.id, path['reservation-id']) }),

  // --- reviews ------------------------------------------------------------

  listReviews: ({ args, query }, op) => {
    const result = L.listReviews(db, args);
    return { body: page(result.items, result.next, op, query) };
  },

  getReview: ({ path }) => ({ body: L.getReview(db, path['review-id']) }),

  createReview: ({ input, member }) => {
    const review = L.createReview(db, member.id, input);
    return { status: 201, body: review, headers: { location: `/reviews/${review.id}` } };
  },

  updateReview: ({ path, input, member }) => ({ body: L.updateReview(db, member.id, path['review-id'], input) }),

  deleteReview: ({ path, member }) => {
    L.deleteReview(db, member.id, path['review-id']);
    return { status: 204 };
  },
};

// Every operation in the contract must have a handler, and every handler must
// name an operation. A mismatch is a programming error, caught at boot.
for (const id of operations.keys()) {
  if (!drafts[id]) throw new Error(`contract operation ${id} has no handler in src/api.js`);
}
for (const id of Object.keys(drafts)) {
  if (!operations.has(id)) throw new Error(`handler ${id} is not an operation in the contract`);
}

// Operations that need a session. Everything else is open, as the contract's
// own listing of public reads implies.
const PRIVATE = new Set([
  'meMembers', 'createReservation', 'mineReservations', 'getReservation',
  'collectReservation', 'renewReservation', 'returnReservation', 'cancelReservation',
  'createReview', 'updateReview', 'deleteReview',
]);

// ---------------------------------------------------------------------------
// Static files

async function serveStatic(req, res, pathname) {
  const relative = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC, relative === '/' || relative === '\\' ? 'index.html' : relative);
  if (!file.startsWith(PUBLIC)) return problem(res, 'NOT_FOUND', 'No such file.');
  let info;
  try {
    info = await stat(file);
  } catch {
    // The client routes on the hash, so an unknown path is the shell.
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
    'cache-control': pathname.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------------------------------------------------------------------------
// Dispatch

const ipOf = (req) => req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'local';

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const found = match(req.method, url.pathname);

  if (!found) {
    // The contract does not describe this request at all, so the client is
    // reading a different API. Serve the app for a GET; anything else is 404.
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    return problem(res, 'NOT_FOUND', 'No such endpoint.');
  }

  const { op, params } = found;
  try {
    const body = op.body ? await readBody(req) : undefined;
    const { path, args, input } = validate(op, { params, query: url.searchParams, body });

    let member = null;
    if (PRIVATE.has(op.id)) {
      member = L.memberForToken(db, cookies(req)[SESSION_COOKIE]);
      if (!member) return problem(res, 'UNAUTHENTICATED', 'Sign in to continue.');
    }

    const out = await drafts[op.id]({
      path, args, input, member, req, res, ip: ipOf(req), query: url.searchParams,
    }, op);

    if (res.headersSent) return;
    if (out.status === 204) {
      res.writeHead(204);
      return res.end();
    }
    for (const [name, value] of Object.entries(out.headers ?? {})) res.setHeader(name, value);
    return send(res, out.status ?? 200, out.body);
  } catch (err) {
    if (err instanceof Invalid) return problem(res, 'INVALID_ARGUMENT', err.message);
    if (err instanceof L.LibraryError) {
      // The schema says which codes each method can return. A handler that
      // fails with something else is a bug, and the document has no response
      // to describe it, so it is reported as one rather than sent as if
      // declared.
      if (!op.errors.has(err.code)) {
        process.stderr.write(`${op.method} ${op.path} threw undeclared ${err.code}: ${err.message}\n`);
        return problem(res, 'INTERNAL', 'The library could not complete that request.');
      }
      return problem(res, err.code, err.message);
    }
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
