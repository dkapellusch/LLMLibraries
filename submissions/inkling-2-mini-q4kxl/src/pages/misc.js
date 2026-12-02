// Subjects & locations pages.
import { esc } from '../lib/html.js';
import { SUBJECT_LIST } from '../lib/data.js';

export function subjectsPage(ctx) {
  const { db } = ctx;
  const counts = db.prepare('SELECT subject, COUNT(*) AS n FROM books GROUP BY subject').all()
    .reduce((acc, r) => ({ ...acc, [r.subject]: r.n }), {});
  const rows = SUBJECT_LIST.map((s) => `
    <a class="subject-row" href="/search?subject=${encodeURIComponent(s.name)}">
      <div>
        <p class="subject-row-name">${esc(s.name)}</p>
        <p class="subject-row-tagline">${esc(s.tagline)}</p>
      </div>
      <span class="subject-row-count">${(counts[s.name] ?? 0).toLocaleString()}</span>
    </a>
  `).join('');
  return `
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">Subjects</span></nav>
<div class="catalog-head">
  <h1 class="page-title">Subjects</h1>
  <p class="page-subtitle">Every shelf, by its name.</p>
</div>
<div class="subject-list">${rows}</div>
`;
}

export function locationsPage(ctx) {
  const { db } = ctx;
  const now = new Date().toISOString();
  const locations = db.prepare(`
    SELECT l.*,
      (SELECT COUNT(*) FROM copies WHERE location_id = l.id) AS copies_total,
      (SELECT COUNT(*) FROM copies c WHERE c.location_id = l.id AND c.status = 'in_library'
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.copy_id = c.id AND r.status = 'ready' AND r.expires_at > ?)) AS copies_available,
      (SELECT COUNT(DISTINCT book_id) FROM copies WHERE location_id = l.id) AS books_total
    FROM locations l ORDER BY l.id
  `).all(now);

  const cards = locations.map((l) => `
    <article class="location-row">
      <div class="location-row-head">
        <p class="location-row-name">${esc(l.name)}</p>
        <p class="location-row-addr">${esc(l.address)}</p>
      </div>
      <p class="location-row-desc">${esc(l.description)}</p>
      <div class="location-row-stats">
        <span><strong>${l.copies_total.toLocaleString()}</strong> copies</span>
        <span><strong>${l.copies_available.toLocaleString()}</strong> available</span>
        <span><strong>${l.books_total.toLocaleString()}</strong> volumes</span>
      </div>
      <a class="btn btn-ghost btn-sm" href="/search?loc=${l.id}">Browse here</a>
    </article>
  `).join('');

  return `
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">Locations</span></nav>
<div class="catalog-head">
  <h1 class="page-title">Locations</h1>
  <p class="page-subtitle">The collection rests in five rooms. The counts below are live.</p>
</div>
<div class="location-list">${cards}</div>
`;
}
