// Shared page pieces.
import { esc, ratingBadge } from '../lib/html.js';
import { csrfInput } from '../lib/render.js';

export function searchForm({ action = '/search', values = {}, hidden = {}, placeholder = 'Search titles, authors, subjects…', buttonLabel = 'Search', csrf = '', auto = false, wide = false }) {
  const v = (name) => (values[name] !== undefined && values[name] !== null ? esc(values[name]) : '');
  const hiddenInputs = Object.entries(hidden).map(([k, val]) => val ? `<input type="hidden" name="${esc(k)}" value="${esc(val)}">` : '').join('');
  const actionAttr = action ? `action="${esc(action)}"` : '';
  return `<form class="search-form${wide ? ' search-form-wide' : ''}" method="get" ${actionAttr} role="search">
  <label class="visually-hidden" for="q">Search the catalog</label>
  ${hiddenInputs}
  <input id="q" name="q" type="search" value="${v('q')}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"${auto ? ' autofocus' : ''}>
  <button type="submit" class="btn btn-primary">${esc(buttonLabel)}</button>
</form>`;
}

export function bookCard(book, { rating = null, reviewCount = 0, available = 0, total = 0, locationName = '' } = {}) {
  const status = available > 0
    ? `<span class="availability availability-ok">${available === 1 ? 'Available' : available + ' available'}</span>`
    : `<span class="availability availability-out">Not available</span>`;
  const ratingHtml = reviewCount > 0
    ? ratingBadge(rating, reviewCount)
    : `<span class="muted small">No reviews yet</span>`;
  return `<article class="book-card">
  <div class="book-card-top">
    <span class="book-card-subject">${esc(book.subject)}</span>
    ${status}
  </div>
  <h3 class="book-card-title"><a href="/books/${book.id}">${esc(book.title)}</a></h3>
  <p class="book-card-author">${esc(book.author)}</p>
  <div class="book-card-meta">
    <span class="book-card-year">${esc(book.year)}</span>
    <span class="dot-sep" aria-hidden="true">·</span>
    <span>${esc(book.publisher || 'Publisher unknown')}</span>
  </div>
  <div class="book-card-rating">${ratingHtml}</div>
</article>`;
}

export function chip(label, href, { active = false, tone = '' } = {}) {
  return `<a class="chip${active ? ' active' : ''}${tone ? ` chip-${tone}` : ''}" href="${esc(href)}">${esc(label)}</a>`;
}


export function emptyState({ title, body, action = '' }) {
  return `<div class="empty-state">
  <p class="empty-title">${esc(title)}</p>
  <p class="muted">${esc(body)}</p>
  ${action}
</div>`;
}

export function ratingInput({ name = 'rating', value = 0 } = {}) {
  const labels = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  const inputs = [1, 2, 3, 4, 5].map((n) => {
    const checked = Number(value) === n ? ' checked' : '';
    const label = labels[n - 1];
    return `<label class="rating-option"><input type="radio" name="${esc(name)}" value="${n}"${checked} required><span class="rating-star" aria-hidden="true">★</span><span class="rating-label">${esc(label)}</span></label>`;
  }).join('');
  return `<div class="rating-input" role="radiogroup" aria-label="Your rating">${inputs}</div>`;
}
