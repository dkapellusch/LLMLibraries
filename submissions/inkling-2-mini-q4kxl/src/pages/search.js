// Catalog search & browse.
import { esc } from '../lib/html.js';
import { searchForm, bookCard, chip, emptyState } from './_common.js';

export function pageWindow(current, total) {
  const pages = [];
  if (total <= 8) {
    for (let i = 1; i <= total; i++) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (current > 4) pages.push('…');
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
  if (current < total - 3) pages.push('…');
  pages.push(total);
  return pages;
}

export function searchPage(ctx) {
  const { db } = ctx;
  const { page, totalPages, results, total, pageSize, q, subject, loc, sort } = ctx.searchParams;

  const baseQuery = new URLSearchParams();
  if (q) baseQuery.set('q', q);
  if (subject) baseQuery.set('subject', subject);
  if (loc) baseQuery.set('loc', loc);
  if (sort) baseQuery.set('sort', sort);

  const href = (newPage) => {
    const p = new URLSearchParams(baseQuery);
    p.set('page', String(newPage));
    return `/search?${p.toString()}`;
  };

  const pager = pageWindow(page, totalPages)
    .map((p) => {
      if (p === '…') return '<span class="pager-ellipsis" aria-hidden="true">…</span>';
      const active = p === page ? ' aria-current="page" class="active"' : '';
      return `<a class="pager-page" href="${esc(href(p))}"${active}>${p}</a>`;
    })
    .join('');

  const pagerTop = total > pageSize ? `
    <div class="pager" role="navigation" aria-label="Catalog pages">
      <a class="pager-link ${page <= 1 ? 'disabled' : ''}" href="${page <= 1 ? '#' : esc(href(Math.max(1, page - 1)))}" aria-disabled="${page <= 1}">← Newer</a>
      <div class="pager-pages">${pager}</div>
      <a class="pager-link ${page >= totalPages ? 'disabled' : ''}" href="${page >= totalPages ? '#' : esc(href(Math.min(totalPages, page + 1)))}" aria-disabled="${page >= totalPages}">Older →</a>
    </div>
  ` : '';

  const subjects = db.prepare('SELECT subject, COUNT(*) AS n FROM books GROUP BY subject ORDER BY n DESC').all();
  const subjectChipHref = (name) => {
    const p = new URLSearchParams(baseQuery);
    if (name) p.set('subject', name);
    else p.delete('subject');
    return `/search?${p.toString()}`;
  };
  const chipHtml = [
    chip('All', subjectChipHref(null), { active: !subject }),
    ...subjects.map((s) => chip(s.subject, subjectChipHref(s.subject), { active: s.subject === subject })),
  ].join('');

  const locations = db.prepare('SELECT id, name FROM locations ORDER BY name').all();
  const locOptions = `<option value="">All locations</option>${locations.map((l) => `<option value="${l.id}"${Number(loc) === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}`;

  const sortOptions = [
    ['relevance', 'Relevance'],
    ['title', 'Title A–Z'],
    ['year', 'Year (newest)'],
    ['rating', 'Highest rated'],
    ['newest', 'Recently catalogued'],
  ].map(([v, label]) => `<option value="${v}"${sort === v ? ' selected' : ''}>${esc(label)}</option>`).join('');

  const resultBlock = results.length === 0
    ? emptyState({
        title: 'No volumes found',
        body: q
          ? `Nothing in the collection matches “${q}”. Try a shorter phrase, or choose a subject above.`
          : 'No volumes match these filters. Try widening your search.',
        action: `<a class="btn btn-ghost" href="/search">Clear the filters</a>`,
      })
    : `<div class="card-grid">${results.map((book) => bookCard(book, {
        rating: book.avg_rating,
        reviewCount: book.review_count,
        available: book.available_copies ?? 0,
        total: book.total_copies ?? 0,
      })).join('')}</div>`;

  const formValues = { q, subject, loc, sort };

  return `
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">${esc(subject || (q ? `Search: ${q}` : 'Catalog'))}</span></nav>
<div class="catalog-head">
  <h1 class="page-title">${esc(subject || (q ? `“${q}”` : 'The collection'))}</h1>
  <p class="page-subtitle">${q ? `${total.toLocaleString()} volume${total === 1 ? '' : 's'} matching your search` : `${total.toLocaleString()} volumes in the collection`}</p>
</div>
${searchForm({ values: { q }, hidden: { subject, loc, sort }, wide: true })}
<form class="catalog-controls" method="get" action="/search">
  ${q ? `<input type="hidden" name="q" value="${esc(q)}">` : ''}
  ${subject ? `<input type="hidden" name="subject" value="${esc(subject)}">` : ''}
  <label class="visually-hidden" for="loc">Filter by location</label>
  <select id="loc" name="loc">${locOptions}</select>
  <label class="visually-hidden" for="sort">Sort by</label>
  <select id="sort" name="sort">${sortOptions}</select>
  <button type="submit" class="btn btn-ghost">Apply</button>
</form>
<div class="chip-row">${chipHtml}</div>
${resultBlock}
${pagerTop}
`;
}
