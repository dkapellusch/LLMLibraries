// Book detail page.
import { esc, stars, yearAgo } from '../lib/html.js';
import { csrfInput } from '../lib/render.js';
import { emptyState, bookCard } from './_common.js';

const COVER_PALETTE = [
  { base: '#22352b', accent: '#c8a24a' },
  { base: '#2a3241', accent: '#c4a35a' },
  { base: '#4a2c2c', accent: '#cf9a6a' },
  { base: '#3a3428', accent: '#d8c98a' },
  { base: '#27332f', accent: '#d7e3c9' },
  { base: '#34202e', accent: '#dfa9c0' },
  { base: '#1f2f3a', accent: '#a9c4d0' },
  { base: '#462b1d', accent: '#e0b36a' },
];

function coverColor(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return COVER_PALETTE[h % COVER_PALETTE.length];
}

function coverFor(book) {
  const { base, accent } = coverColor(book.title);
  const initial = (book.title.trim()[0] || 'A').toUpperCase();
  return `<div class="book-cover" style="--cover-base:${base};--cover-accent:${accent}" aria-hidden="true">
    <span class="cover-frame">
      <span class="cover-initial">${esc(initial)}</span>
      <span class="cover-rule"></span>
      <span class="cover-subject">${esc(book.subject)}</span>
    </span>
  </div>`;
}

function ratingInput({ name = 'rating', value = 0 } = {}) {
  const labels = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  const inputs = [1, 2, 3, 4, 5].map((n) => {
    const checked = Number(value) === n ? ' checked' : '';
    const label = labels[n - 1];
    return `<label class="rating-option"><input type="radio" name="${esc(name)}" value="${n}"${checked} required><span class="rating-star" aria-hidden="true">★</span><span class="rating-label">${esc(label)}</span></label>`;
  }).join('');
  return `<div class="rating-input" role="radiogroup" aria-label="Your rating">${inputs}</div>`;
}

function copyRow({ copy, book, user, csrf, now }) {
  const reservations = copy.reservations || [];
  const ready = reservations.find((r) => r.status === 'ready' && r.expires_at > now);
  const myPledge = reservations.find((r) => r.user_id === user?.id && (r.status === 'queued' || r.status === 'ready'));
  const ownerReady = ready && ready.user_id !== user?.id;
  const free = copy.status === 'in_library' && !ready;

  let statusPill = '';
  if (ready) statusPill = '<span class="pill pill-ready">Ready for a reader</span>';
  else if (copy.status === 'in_library') statusPill = '<span class="pill pill-ok">On the shelf</span>';
  else statusPill = '<span class="pill pill-out">On loan</span>';

  const actions = [];

  if (!user) {
    if (free) {
      actions.push(`<a class="btn btn-primary btn-sm" href="/login?next=${encodeURIComponent('/books/' + book.id)}">Check out</a>`);
    } else {
      actions.push(`<a class="btn btn-ghost btn-sm" href="/register">Join the collection</a>`);
    }
  } else if (free) {
    actions.push(`<form method="post" action="/books/${book.id}/checkout" class="inline-form">
      ${csrfInput(csrf)}
      <input type="hidden" name="copy_id" value="${copy.id}">
      <button type="submit" class="btn btn-primary btn-sm">Check out</button>
    </form>`);
  } else if (ready) {
    if (ready.user_id === user.id) {
      const hrs = Math.max(0, Math.round((new Date(ready.expires_at) - Date.now()) / 3600000));
      actions.push(`<form method="post" action="/reservations/${ready.id}/claim" class="inline-form">${csrfInput(csrf)}<button type="submit" class="btn btn-primary btn-sm">Claim</button></form>`);
      actions.push(`<span class="muted small">${hrs}h left</span>`);
    } else {
      actions.push(`<span class="muted small">Reserved by a reader</span>`);
    }
    if (myPledge && myPledge.status === 'queued') {
      actions.push(`<span class="queue-line">You’re #${copy.queue_position_for_user} in line</span>`);
      actions.push(`<form method="post" action="/reservations/${myPledge.id}/cancel" class="inline-form">${csrfInput(csrf)}<button type="submit" class="link-btn">Cancel</button></form>`);
    } else if (!myPledge) {
      actions.push(`<form method="post" action="/books/${book.id}/reserve" class="inline-form">
        ${csrfInput(csrf)}
        <input type="hidden" name="copy_id" value="${copy.id}">
        <button type="submit" class="link-btn">Queue me</button>
      </form>`);
    }
  } else if (myPledge && myPledge.status === 'queued') {
    const pos = copy.queue_position_for_user;
    actions.push(`<span class="queue-line">You’re #${pos} in line</span>`);
    actions.push(`<form method="post" action="/reservations/${myPledge.id}/cancel" class="inline-form">${csrfInput(csrf)}<button type="submit" class="link-btn">Cancel</button></form>`);
  } else if (myPledge && myPledge.status === 'ready') {
    actions.push(`<span class="queue-line">You’re next</span>`);
  } else {
    actions.push(`<form method="post" action="/books/${book.id}/reserve" class="inline-form">
      ${csrfInput(csrf)}
      <input type="hidden" name="copy_id" value="${copy.id}">
      <button type="submit" class="btn btn-ghost btn-sm">Join the queue</button>
    </form>`);
  }

  const myPledgeLabel = myPledge && myPledge.status === 'queued'
    ? `<span class="dot-sep" aria-hidden="true">·</span><span class="small muted">You’re #${copy.queue_position_for_user}</span>`
    : '';

  return `<li class="copy-row">
    <div class="copy-info">
      <span class="copy-location">${esc(copy.location_name || 'Unknown location')}</span>
      <span class="copy-meta"><span class="copy-barcode">${esc(copy.barcode)}</span>${myPledgeLabel}</span>
    </div>
    <div class="copy-right">
      ${statusPill}
      <div class="copy-actions">${actions.join('')}</div>
    </div>
  </li>`;
}

export function detailPage(ctx) {
  const { user, csrf } = ctx;
  const book = ctx.detail.book;
  const copies = ctx.detail.copies;
  const reviews = ctx.detail.reviews;
  const stats = ctx.detail.stats;
  const related = ctx.detail.related;
  const now = new Date().toISOString();

  const availableCopies = copies.filter((c) => c.status === 'in_library' && !c.reservations?.some((r) => r.status === 'ready' && r.expires_at > now));
  const summary = availableCopies.length > 0
    ? `<span class="availability availability-ok">${availableCopies.length === 1 ? '1 copy available' : `${availableCopies.length} copies available`}</span>`
    : `<span class="availability availability-out">No copy available</span>`;

  const copyRows = copies.map((c) => copyRow({ copy: c, book, user, csrf, now })).join('');

  const reviewRows = reviews.length === 0
    ? emptyState({ title: 'No reviews yet', body: 'Be the first to share a word about this volume.' })
    : reviews.map((r) => `
      <li class="review-row">
        <div class="review-head">
          <span class="review-author">${esc(r.display_name)}</span>
          ${r.user_id === user?.id ? '<span class="tag tag-mine">You</span>' : ''}
          <span class="review-when">${esc(yearAgo(r.updated_at || r.created_at))}</span>
        </div>
        <div class="review-rating">${stars(r.rating)}</div>
        ${r.comment ? `<p class="review-comment">${esc(r.comment)}</p>` : ''}
      </li>
    `).join('');

  const myReview = reviews.find((r) => r.user_id === user?.id);
  const reviewForm = user ? `
    <form class="review-form" method="post" action="/books/${book.id}/review">
      ${csrfInput(csrf)}
      <p class="review-form-title">${myReview ? 'Update your review' : 'Leave a review'}</p>
      ${ratingInput({ value: myReview ? myReview.rating : 0 })}
      <label class="visually-hidden" for="comment">Your review</label>
      <textarea id="comment" name="comment" rows="3" maxlength="1000" placeholder="A few words about this volume — its binding, its plates, the way it made you feel…">${esc(myReview?.comment || '')}</textarea>
      <div class="review-form-actions">
        <button type="submit" class="btn btn-primary">${myReview ? 'Update review' : 'Post review'}</button>
      </div>
    </form>
  ` : `<div class="review-form-signin"><a class="btn btn-ghost" href="/login?next=${encodeURIComponent('/books/' + book.id)}">Sign in to review this volume</a></div>`;

  const statsLine = stats.count
    ? `<span class="detail-rating">${stars(stats.avg)}<span class="rating-num">${stats.avg.toFixed(1)}</span><span class="muted">· ${stats.count} review${stats.count === 1 ? '' : 's'}</span></span>`
    : `<span class="muted small">No reviews yet</span>`;

  const relatedHtml = related.length === 0
    ? ''
    : `<section class="more-section">
        <div class="section-head"><h2>More from ${esc(book.subject)}</h2><a class="section-link" href="/search?subject=${encodeURIComponent(book.subject)}">More of ${esc(book.subject)} →</a></div>
        <div class="card-grid">${related.map((b) => bookCard(b, {
          rating: b.avg_rating,
          reviewCount: b.review_count,
          available: b.available_copies ?? 0,
          total: b.total_copies ?? 0,
        })).join('')}</div>
      </section>`;

  return `
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/search?subject=${encodeURIComponent(book.subject)}">${esc(book.subject)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(book.title)}</span></nav>
<div class="detail-head">
  ${coverFor(book)}
  <div class="detail-main">
    <p class="eyebrow">${esc(book.subject)} · ${esc(book.year)}</p>
    <h1 class="detail-title">${esc(book.title)}</h1>
    <p class="detail-author">by <a href="/search?q=${encodeURIComponent(book.author)}">${esc(book.author)}</a></p>
    <p class="detail-citation"><span>${esc(book.publisher || 'Publisher unknown')}</span><span class="dot-sep" aria-hidden="true">·</span><span>${book.pages.toLocaleString()} pages</span><span class="dot-sep" aria-hidden="true">·</span><span>ISBN ${esc(book.isbn)}</span></p>
    <div class="detail-meta-row">${summary}<span class="dot-sep" aria-hidden="true">·</span>${statsLine}</div>
    <p class="detail-edition">${esc(book.edition || 'First edition')} · ${esc(book.condition_note || '')}</p>
    <p class="detail-description">${esc(book.description)}</p>
  </div>
</div>
<section class="copies-section">
  <div class="section-head">
    <h2>Copies in the collection</h2>
    <span class="section-note">${copies.length === 1 ? '1 copy' : `${copies.length} copies`}</span>
  </div>
  <ul class="copies-list">${copyRows}</ul>
</section>
<section id="reviews" class="reviews-section">
  <div class="section-head">
    <h2>Reader reviews</h2>
    <span class="section-note">${statsLine || ''}</span>
  </div>
  ${reviewForm}
  <ul class="review-list">${reviewRows}</ul>
</section>
${relatedHtml}
`;
}
