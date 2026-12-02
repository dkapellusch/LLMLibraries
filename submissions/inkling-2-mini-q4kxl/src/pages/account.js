// Member account dashboard.
import { esc, stars, yearAgo, formatDate, formatDateTime } from '../lib/html.js';
import { csrfInput } from '../lib/render.js';
import { emptyState } from './_common.js';

function loanCard(loan, user, csrf, now) {
  const overdueDays = Math.floor((now - new Date(loan.due_at)) / 86400000);
  const overdue = overdueDays >= 1;
  const dueLabel = formatDate(loan.due_at);

  const renewAllowed = loan.renewed_count === 0 && loan.has_queue === 0;
  const renewAction = renewAllowed
    ? `<form method="post" action="/account/loans/${loan.id}/renew" class="inline-form">${csrfInput(csrf)}<button type="submit" class="btn btn-ghost btn-sm">Renew</button></form>`
    : '';

  const actions = [];
  actions.push(`<form method="post" action="/account/loans/${loan.id}/return" class="inline-form" data-no-confirm>${csrfInput(csrf)}<button type="submit" class="btn btn-primary btn-sm">Return</button></form>`);
  if (renewAction) actions.push(renewAction);
  if (!renewAllowed && loan.renewed_count >= 1) actions.push(`<span class="muted small">Renewal used</span>`);
  if (!renewAllowed && loan.renewed_count === 0 && loan.has_queue > 0) actions.push(`<span class="muted small">A reader is waiting</span>`);

  return `<article class="loan-row">
    <div class="loan-book">
      <a class="loan-title" href="/books/${loan.book_id}">${esc(loan.title)}</a>
      <span class="muted small">${esc(loan.author)} · </span>
      <span class="loan-copy">${esc(loan.location_name)} · ${esc(loan.barcode)}</span>
    </div>
    <div class="loan-due">${overdue ? `<span class="overdue-flag">Overdue by ${overdueDays} day${overdueDays === 1 ? '' : 's'}</span>` : `<span class="muted small">Due ${esc(dueLabel)}</span>`}</div>
    <div class="loan-actions">${actions.join('')}</div>
  </article>`;
}

function reservationRow(res, user, csrf, now) {
  const ready = res.status === 'ready';
  const queued = res.status === 'queued';
  const statusPill = ready
    ? '<span class="pill pill-ready">Ready</span>'
    : queued
      ? '<span class="pill pill-queued">Queued</span>'
      : '<span class="pill pill-done">' + (res.status === 'fulfilled' ? 'Fulfilled' : 'Cancelled') + '</span>';

  const position = queued ? `<span class="queue-line small">You’re #${res.queue_position} in line</span>` : '';
  const expiry = ready
    ? `<span class="muted small">Expires ${formatDateTime(res.expires_at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>`
    : '';

  const actions = [];
  if (ready) {
    actions.push(`<form method="post" action="/reservations/${res.id}/claim" class="inline-form">${csrfInput(csrf)}<button type="submit" class="btn btn-primary btn-sm">Claim</button></form>`);
  }
  if (ready || queued) {
    actions.push(`<form method="post" action="/reservations/${res.id}/cancel" class="inline-form">${csrfInput(csrf)}<button type="submit" class="link-btn">Cancel</button></form>`);
  }

  return `<li class="reservation-row">
    <div class="reservation-book">
      <a class="loan-title" href="/books/${res.book_id}">${esc(res.title)}</a>
      <span class="muted small">${esc(res.author)} · </span>
      <span class="loan-copy">${esc(res.location_name)} · ${esc(res.barcode)}</span>
    </div>
    <div class="reservation-status">${statusPill}${position}${expiry}</div>
    <div class="reservation-actions">${actions.join('')}</div>
  </li>`;
}

export function accountPage(ctx) {
  const { user, csrf } = ctx;
  const data = ctx.account;
  const now = new Date();

  const openLoans = data.loans.filter((l) => !l.returned_at);
  const activeRes = data.reservations.filter((r) => r.status === 'queued' || r.status === 'ready');
  const doneRes = data.reservations.filter((r) => r.status === 'fulfilled' || r.status === 'cancelled');
  const myReviews = data.reviews;
  const overdueCount = openLoans.filter((l) => new Date(l.due_at) < now).length;

  const loanSection = openLoans.length === 0
    ? emptyState({ title: 'Nothing on loan', body: 'Your loans will appear here. Browse the collection to find a volume worth keeping.', action: '<a class="btn btn-ghost" href="/search">Browse the collection</a>' })
    : `<div class="loan-list">${openLoans.map((l) => loanCard(l, user, csrf, now)).join('')}</div>`;

  const reservationsSection = activeRes.length === 0
    ? emptyState({ title: 'No active reservations', body: 'Anything you queue up here will move to the top of the pile when the copy is returned.' })
    : `<ol class="reservation-list">${activeRes.map((r) => reservationRow(r, user, csrf, now)).join('')}</ol>`;

  const doneSection = doneRes.length > 0
    ? `<section class="section account-section">
        <div class="section-head"><h2>Past reservations</h2></div>
        <ol class="reservation-list done">${doneRes.slice(0, 6).map((r) => reservationRow(r, user, csrf, now)).join('')}</ol>
      </section>`
    : '';

  const shownReviews = myReviews.slice(0, 12);
  const reviewSection = myReviews.length === 0
    ? emptyState({ title: 'No reviews yet', body: 'Share your thoughts on a volume. One per volume, and you can update it later.' })
    : `<ul class="my-reviews">${shownReviews.map((r) => `
      <li class="my-review-row">
        <div>
          <a class="loan-title" href="/books/${r.book_id}">${esc(r.title)}</a>
          <span class="muted small"> · ${esc(r.author)}</span>
        </div>
        <div>${stars(r.rating)}</div>
        <p class="my-review-comment">${esc(r.comment || '')}</p>
        <span class="muted small">Updated ${esc(yearAgo(r.updated_at))}</span>
      </li>
    `).join('')}</ul>${myReviews.length > shownReviews.length ? `<p class="muted small" style="margin-top:12px">${myReviews.length - shownReviews.length} more reviews — see them on the book pages.</p>` : ''}`;

  return `
<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">Account</span></nav>
<div class="account-head">
  <p class="eyebrow">Welcome back</p>
  <h1 class="page-title">${esc(user.display_name)}</h1>
  <p class="page-subtitle">${openLoans.length} on loan${overdueCount ? ` · ${overdueCount} overdue` : ''} · ${activeRes.length} in queue · ${myReviews.length} review${myReviews.length === 1 ? '' : 's'}</p>
</div>
<section class="section account-section">
  <div class="section-head"><h2>On loan</h2><span class="section-note">${openLoans.length} open</span></div>
  ${loanSection}
</section>
<section class="section account-section">
  <div class="section-head"><h2>Reservations</h2><span class="section-note">${activeRes.length} active</span></div>
  ${reservationsSection}
</section>
${doneSection}
<section class="section account-section">
  <div class="section-head"><h2>My reviews</h2><span class="section-note">${myReviews.length}</span></div>
  ${reviewSection}
</section>
`;
}
