function searchBooks(db, { q, subject, locationId, sort = 'relevance', limit = 60, offset = 0 } = {}) {
  const where = [];
  const args = [];
  if (q && q.trim()) {
    where.push(`(title LIKE ? OR author LIKE ? OR subject LIKE ? OR description LIKE ?)`);
    const like = `%${q.trim()}%`;
    args.push(like, like, like, like);
  }
  if (subject) {
    where.push('subject = ?');
    args.push(subject);
  }
  if (locationId) {
    where.push('EXISTS (SELECT 1 FROM copies c WHERE c.book_id = books.id AND c.location_id = ?)');
    args.push(locationId);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  let orderSql;
  if (q && sort === 'relevance') {
    orderSql = 'ORDER BY created_at DESC';
  } else if (sort === 'title') {
    orderSql = 'ORDER BY title COLLATE NOCASE ASC';
  } else if (sort === 'newest') {
    orderSql = 'ORDER BY created_at DESC, id DESC';
  } else if (sort === 'oldest') {
    orderSql = 'ORDER BY year ASC, title ASC';
  } else {
    orderSql = 'ORDER BY created_at DESC, id DESC';
  }

  let rows;
  if (q && q.trim() && sort === 'relevance') {
    // Score in JS, then order.
    const all = db.prepare(`SELECT DISTINCT books.* FROM books ${whereSql}`).all(...args);
    const ql = q.trim().toLowerCase();
    rows = all.map((b) => {
      let score = 0;
      const title = b.title.toLowerCase();
      const author = b.author.toLowerCase();
      const subject = b.subject.toLowerCase();
      const desc = b.description.toLowerCase();
      if (title === ql) score += 100;
      else if (title.startsWith(ql)) score += 70;
      else if (title.includes(ql)) score += 45;
      if (author.startsWith(ql)) score += 40;
      else if (author.includes(ql)) score += 25;
      if (subject.includes(ql)) score += 18;
      if (desc.includes(ql)) score += 8;
      return { ...b, score };
    }).sort((a, b) => b.score - a.score || b.created_at.localeCompare(a.created_at));
    rows = rows.slice(offset, offset + limit);
  } else {
    rows = db.prepare(`SELECT books.* FROM books ${whereSql} ${orderSql} LIMIT ? OFFSET ?`).all(...args, limit, offset);
  }

  // Attach copy stats to each row.
  const statsStmt = db.prepare(`SELECT COUNT(*) AS total,
                                       SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available
                                FROM copies WHERE book_id = ?`);
  for (const r of rows) {
    const s = statsStmt.get(r.id);
    r.copies_total = s.total || 0;
    r.copies_available = s.available || 0;
  }
  return rows;
}

function countBooks(db, { q, subject, locationId } = {}) {
  const where = [];
  const args = [];
  if (q && q.trim()) {
    where.push(`(title LIKE ? OR author LIKE ? OR subject LIKE ? OR description LIKE ?)`);
    const like = `%${q.trim()}%`;
    args.push(like, like, like, like);
  }
  if (subject) {
    where.push('subject = ?');
    args.push(subject);
  }
  if (locationId) {
    where.push('EXISTS (SELECT 1 FROM copies c WHERE c.book_id = books.id AND c.location_id = ?)');
    args.push(locationId);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.prepare(`SELECT COUNT(*) n FROM books ${whereSql}`).get(...args).n;
}

function getBook(db, id) {
  const b = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
  if (!b) return null;
  const copiesStmt = db.prepare(`SELECT c.*, l.name AS location_name, l.code AS location_code
                                FROM copies c JOIN locations l ON l.id = c.location_id
                                WHERE c.book_id = ? ORDER BY l.name, c.id`);
  b.copies = copiesStmt.all(b.id);
  b.copies_total = b.copies.length;
  b.copies_available = b.copies.filter((c) => c.status === 'available').length;
  const queuePos = db.prepare(`SELECT COUNT(*) n FROM loans WHERE book_id = ? AND status = 'queued'`).get(b.id).n;
  b.queued = queuePos;
  const revStmt = db.prepare(`SELECT r.*, m.username FROM reviews r JOIN members m ON m.id = r.member_id
                             WHERE r.book_id = ? ORDER BY r.created_at DESC, r.id DESC`);
  b.reviews = revStmt.all(b.id);
  b.reviews_count = b.reviews.length;
  b.reviews_avg = b.reviews_count
    ? Math.round((b.reviews.reduce((s, r) => s + r.rating, 0) / b.reviews_count) * 10) / 10
    : null;
  return b;
}

function listSubjects(db) {
  return db.prepare('SELECT subject, COUNT(*) n FROM books GROUP BY subject ORDER BY subject ASC').all();
}

function listLocations(db) {
  return db.prepare(`SELECT l.*,
    (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id) AS copies_total,
    (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id AND c.status = 'available') AS available,
    (SELECT COUNT(DISTINCT book_id) FROM copies c WHERE c.location_id = l.id) AS books
    FROM locations l ORDER BY l.name ASC`).all();
}

function getLocation(db, id) {
  const loc = db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
  if (!loc) return null;
  loc.copies_total = db.prepare('SELECT COUNT(*) n FROM copies WHERE location_id = ?').get(loc.id).n;
  loc.available = db.prepare("SELECT COUNT(*) n FROM copies WHERE location_id = ? AND status = 'available'").get(loc.id).n;
  loc.books = db.prepare('SELECT COUNT(DISTINCT book_id) n FROM copies WHERE location_id = ?').get(loc.id).n;
  return loc;
}

function recentReviews(db, limit = 6) {
  return db.prepare(`SELECT r.*, m.username, b.title, b.subject, b.id AS book_id_ref
    FROM reviews r
    JOIN members m ON m.id = r.member_id
    JOIN books b ON b.id = r.book_id
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ?`).all(limit);
}

function recentBooks(db, limit = 8) {
  return db.prepare(`SELECT * FROM books ORDER BY created_at DESC, id DESC LIMIT ?`).all(limit);
}

function homeStats(db) {
  const books = db.prepare('SELECT COUNT(*) n FROM books').get().n;
  const copiesTotal = db.prepare('SELECT COUNT(*) n FROM copies').get().n;
  const available = db.prepare("SELECT COUNT(*) n FROM copies WHERE status = 'available'").get().n;
  const active = db.prepare("SELECT COUNT(*) n FROM loans WHERE status = 'active'").get().n;
  const queued = db.prepare("SELECT COUNT(*) n FROM loans WHERE status = 'queued'").get().n;
  const members = db.prepare('SELECT COUNT(*) n FROM members').get().n;
  const reviews = db.prepare('SELECT COUNT(*) n FROM reviews').get().n;
  const locations = db.prepare('SELECT COUNT(*) n FROM locations').get().n;
  return { books, copiesTotal, available, active, queued, members, reviews, locations };
}

module.exports = {
  searchBooks, countBooks, getBook, listSubjects, listLocations, getLocation,
  recentReviews, recentBooks, homeStats, booksAtLocation,
};

function booksAtLocation(db, locationId, limit = 60) {
  const rows = db.prepare(`
    SELECT b.id, b.title, b.author, b.year, b.subject, b.created_at,
      (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id) AS copies_total,
      (SELECT COUNT(*) FROM copies c WHERE c.book_id = b.id AND c.status = 'available') AS copies_available,
      (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.status = 'queued') AS queued
    FROM books b
    WHERE EXISTS (SELECT 1 FROM copies c WHERE c.book_id = b.id AND c.location_id = ?)
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT ?`).all(locationId, limit);
  return rows;
}
