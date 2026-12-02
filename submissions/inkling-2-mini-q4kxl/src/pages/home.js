// Home page: hero, catalog stats, subject shelves, featured volumes.
import { esc } from '../lib/html.js';
import { searchForm, bookCard } from './_common.js';

export function homePage(ctx) {
  const { db } = ctx;
  const books = db.prepare('SELECT COUNT(*) AS n FROM books').get().n;
  const copies = db.prepare('SELECT COUNT(*) AS n FROM copies').get().n;
  const locations = db.prepare('SELECT COUNT(*) AS n FROM locations').get().n;
  const members = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const reviews = db.prepare('SELECT COUNT(*) AS n FROM reviews').get().n;
  const available = db.prepare(`
    SELECT COUNT(*) AS n FROM copies
    WHERE status = 'in_library'
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = copies.id AND r.status = 'ready' AND r.expires_at > ?)
  `).get(new Date().toISOString()).n;

  const subjects = db.prepare(`
    SELECT subject, COUNT(*) AS n FROM books GROUP BY subject ORDER BY n DESC
  `).all();

  const featured = db.prepare(`
    SELECT b.*, COUNT(r.id) AS review_count, AVG(r.rating) AS avg_rating
    FROM books b
    JOIN reviews r ON r.book_id = b.id
    GROUP BY b.id
    HAVING review_count >= 3
    ORDER BY avg_rating DESC, review_count DESC
    LIMIT 6
  `).all();

  const recent = db.prepare(`
    SELECT b.*, COUNT(r.id) AS review_count, AVG(r.rating) AS avg_rating
    FROM books b LEFT JOIN reviews r ON r.book_id = b.id
    GROUP BY b.id
    ORDER BY b.id DESC
    LIMIT 6
  `).all();

  const locationsList = db.prepare(`
    SELECT l.*,
      (SELECT COUNT(*) FROM copies WHERE location_id = l.id) AS copies_total,
      (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id AND c.status = 'in_library'
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = c.id AND r.status = 'ready' AND r.expires_at > ?)) AS copies_available
    FROM locations l ORDER BY l.id
  `).all(new Date().toISOString());

  const subjectCards = subjects.map((s) => `
    <a class="subject-card" href="/search?subject=${encodeURIComponent(s.subject)}">
      <span class="subject-name">${esc(s.subject)}</span>
      <span class="subject-count">${s.n.toLocaleString()} volumes</span>
    </a>
  `).join('');

  const featuredHtml = featured.map((b) => {
    const avail = db.prepare(`
      SELECT COUNT(*) AS n FROM copies c WHERE c.book_id = ? AND c.status = 'in_library'
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = c.id AND r.status = 'ready' AND r.expires_at > ?)
    `).get(b.id, new Date().toISOString()).n;
    const total = db.prepare('SELECT COUNT(*) AS n FROM copies WHERE book_id = ?').get(b.id).n;
    return bookCard(b, { rating: b.avg_rating, reviewCount: b.review_count, available: avail, total });
  }).join('');

  const recentHtml = recent.map((b) => {
    const avail = db.prepare(`
      SELECT COUNT(*) AS n FROM copies c WHERE c.book_id = ? AND c.status = 'in_library'
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = c.id AND r.status = 'ready' AND r.expires_at > ?)
    `).get(b.id, new Date().toISOString()).n;
    const total = db.prepare('SELECT COUNT(*) AS n FROM copies WHERE book_id = ?').get(b.id).n;
    return bookCard(b, { rating: b.avg_rating, reviewCount: b.review_count, available: avail, total });
  }).join('');

  const locationsHtml = locationsList.map((l) => `
    <a class="location-card" href="/locations">
      <span class="location-name">${esc(l.name)}</span>
      <span class="location-meta">${l.copies_available.toLocaleString()} of ${l.copies_total.toLocaleString()} copies on the shelf</span>
    </a>
  `).join('');

  return `
<section class="hero">
  <div class="hero-inner">
    <p class="eyebrow">A private collection · Est. 1892</p>
    <h1 class="hero-title">Rare books,<br>kept in trust.</h1>
    <p class="hero-lede">Every volume is held carefully, searchable, and in the hands of readers who value what it is.</p>
    ${searchForm({ values: { q: ctx.query.get('q') || '' }, csrf: ctx.csrf, wide: true, auto: true })}
    <ul class="hero-stats">
      <li><span class="hero-stat-num">${books.toLocaleString()}</span><span class="hero-stat-label">Volumes</span></li>
      <li><span class="hero-stat-num">${copies.toLocaleString()}</span><span class="hero-stat-label">Copies</span></li>
      <li><span class="hero-stat-num">${available.toLocaleString()}</span><span class="hero-stat-label">Available</span></li>
      <li><span class="hero-stat-num">${reviews.toLocaleString()}</span><span class="hero-stat-label">Reviews</span></li>
      <li><span class="hero-stat-num">${members.toLocaleString()}</span><span class="hero-stat-label">Members</span></li>
    </ul>
  </div>
</section>

<section class="section">
  <div class="section-head">
    <h2>Browse by subject</h2>
    <a class="section-link" href="/search">View the catalog →</a>
  </div>
  <div class="subject-grid">${subjectCards}</div>
</section>

<section class="section">
  <div class="section-head">
    <h2>The finest shelves</h2>
    <span class="section-note">Most loved by readers</span>
  </div>
  <div class="card-grid">${featuredHtml}</div>
</section>

<section class="section">
  <div class="section-head">
    <h2>Recently catalogued</h2>
    <span class="section-note">New additions to the collection</span>
  </div>
  <div class="card-grid">${recentHtml}</div>
</section>

<section class="section">
  <div class="section-head">
    <h2>Five locations</h2>
    <a class="section-link" href="/locations">All locations →</a>
  </div>
  <div class="location-grid">${locationsHtml}</div>
</section>
`;
}
