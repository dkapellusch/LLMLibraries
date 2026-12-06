// The client: a hash-routed single page over the REST contract. Every view is a
// function that returns a string or a fragment and then wires its own events,
// so there is no framework and no build step.
import { api, ApiError } from './api.js';

const app = document.querySelector('#main');
const notice = document.querySelector('#notice');

// ---------------------------------------------------------------------------
// Small helpers

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const html = (strings, ...values) => strings.reduce(
  (out, part, i) => out + part + (values[i] == null ? '' : values[i]),
  '',
);

// A block of markup inserted into the page.
const frag = (markup) => {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content;
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const date = (value, opts = {}) => (value
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...opts }).format(new Date(value))
  : '');

const year = (value) => (value ? String(value) : 'n.d.');

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

const GENRE_TITLE = {
  FICTION: 'Fiction',
  POETRY: 'Poetry',
  HISTORY: 'History',
  PHILOSOPHY: 'Philosophy',
  SCIENCE: 'Science',
  TRAVEL: 'Travel',
  BIOGRAPHY: 'Biography',
  DRAMA: 'Drama',
};

const STATUS_TITLE = {
  QUEUED: 'In the queue',
  READY: 'Ready to collect',
  ON_LOAN: 'On loan',
  RETURNED: 'Returned',
  RELEASED: 'Released',
};

function stars(rating) {
  if (rating == null) return '';
  const full = Math.floor(rating);
  return '★'.repeat(full) + (rating - full >= 0.5 ? '½' : '');
}

function announce(message, tone = 'info') {
  const el = document.createElement('div');
  el.className = 'notice';
  el.dataset.tone = tone;
  el.innerHTML = `<span>${esc(message)}</span><button type="button" aria-label="Dismiss">×</button>`;
  $('button', el).addEventListener('click', () => el.remove());
  notice.append(el);
  setTimeout(() => el.remove(), 6000);
}

// Runs an async action, showing its error as a notice rather than losing it.
async function attempt(action) {
  try {
    return await action();
  } catch (err) {
    announce(errorText(err), 'error');
    return undefined;
  }
}

const errorText = (err) => (err instanceof ApiError
  ? err.detail
  : 'The library could not complete that request.');

// ---------------------------------------------------------------------------
// Session

let member = null;

async function loadSession() {
  try {
    member = await api.me();
  } catch {
    member = null;
  }
  const signedIn = Boolean(member);
  $$('[data-auth-only]').forEach((el) => { el.hidden = !signedIn; });
  $$('[data-anon-only]').forEach((el) => { el.hidden = signedIn; });
  markNav();
  return member;
}

function markNav() {
  const current = location.hash.replace(/^#\//, '').split(/[/?]/)[0] || 'home';
  $$('[data-nav]').forEach((el) => {
    const name = el.dataset.nav;
    const active = (current === 'home' && name === 'home')
      || (current === 'books' && name === 'catalog')
      || (current === 'search' && name === 'catalog')
      || current === name;
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

// ---------------------------------------------------------------------------
// Shared pieces

const searchBar = (value = '') => html`
  <form class="search" role="search" data-search>
    <input type="search" name="q" value="${esc(value)}" placeholder="Title, author, or a phrase"
      aria-label="Search the catalog" autocomplete="off" ${value ? '' : 'autofocus'}>
    <button class="button" type="submit">Search</button>
  </form>
`;

function wireSearch(root) {
  $$('[data-search]', root).forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const q = new FormData(form).get('q').toString().trim();
      if (!q) return;
      location.hash = `#/search?text=${encodeURIComponent(q)}`;
    });
  });
}

function card(book) {
  const available = book.available_copies > 0;
  const state = available
    ? (book.available_copies === book.copies ? 'On the shelf' : `${book.available_copies} of ${book.copies} on the shelf`)
    : book.waiting > 0
      ? `All out · ${book.waiting} waiting`
      : 'All copies out';
  const branch = book.location_name ?? book.location?.name ?? '';
  return `
    <li class="card">
      <a class="card__link" href="#/books/${esc(book.id)}">
        <span class="card__spine" aria-hidden="true">
          <span class="card__mark">${esc(GENRE_TITLE[book.genre] ?? book.genre)}</span>
          <span class="card__title">${esc(book.title)}</span>
          <span class="card__mark">${year(book.year)}</span>
        </span>
        <span class="card__author">${esc(book.author)}</span>
      </a>
      <div class="card__meta">
        <span>${esc(branch)}</span>
        <span aria-hidden="true">·</span>
        <span class="card__state ${available ? 'card__state--in' : 'card__state--out'}">${state}</span>
      </div>
    </li>
  `;
}

function bookStateText(book) {
  const { copies, available_copies: available, waiting } = book;
  if (available === copies) return copies === 1 ? 'The copy is on the shelf' : `All ${copies} copies are on the shelf`;
  if (available > 0) return `${available} of ${copies} copies on the shelf`;
  if (waiting > 0) return `All copies are out, and ${plural(waiting, 'member')} ${waiting === 1 ? 'is' : 'are'} waiting`;
  return 'All copies are out';
}

const GENRES = ['FICTION', 'POETRY', 'HISTORY', 'PHILOSOPHY', 'SCIENCE', 'TRAVEL', 'BIOGRAPHY', 'DRAMA'];

// ---------------------------------------------------------------------------
// Views

async function homeView() {
  const [branches, latest] = await Promise.all([
    api.locations(),
    api.listBooks({ sort: '-create_time', limit: 8 }),
  ]);
  const titles = branches.items.reduce((sum, b) => sum + b.titles, 0);

  app.replaceChildren(frag(`
    <section class="wrap">
      <div class="hero">
        <div>
          <h1>A library of <em>${titles.toLocaleString('en-GB')}</em> quiet books.</h1>
          <p>Rare and out-of-print titles across five branches, each copy kept on a real shelf and lent to one member at a time.</p>
          ${searchBar()}
        </div>
        <div class="stats">
          <div><span class="stat__value">${titles.toLocaleString('en-GB')}</span><span class="stat__label">Titles</span></div>
          <div><span class="stat__value">${branches.items.length}</span><span class="stat__label">Branches</span></div>
          <div><span class="stat__value">1500&ndash;1935</span><span class="stat__label">Imprints</span></div>
        </div>
      </div>
    </section>

    <section class="wrap band band--tight">
      <div class="results-head">
        <h2>Recently accessioned</h2>
        <a class="button--link" href="#/catalog?sort=-create_time">Browse the full catalog</a>
      </div>
      <ul class="grid">${latest.items.map(card).join('')}</ul>
    </section>

    <section class="wrap band">
      <div class="results-head"><h2>Branches</h2></div>
      <div class="branches">
        ${branches.items.map((b) => `
          <article class="branch">
            <h3><a href="#/branches?at=${esc(b.id)}">${esc(b.name)}</a></h3>
            <span class="label">${plural(b.titles, 'title')}</span>
            <p>${esc(b.address)} · ${esc(b.hours)}</p>
          </article>
        `).join('')}
      </div>
    </section>
  `));
}

async function catalogView(params) {
  const query = params.searchParams;
  const sort = query.get('sort') ?? '-create_time';
  const genre = query.get('genre');
  const locationId = query.get('location_id');
  const cursor = query.get('cursor');

  const [branches, page] = await Promise.all([
    api.locations(),
    api.listBooks({ sort, genre, location_id: locationId, cursor, limit: 24 }),
  ]);

  const qs = (patch) => {
    const next = new URLSearchParams(query);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) next.delete(k);
      else next.set(k, v);
    }
    next.delete('cursor');
    const s = next.toString();
    return s ? `#/catalog?${s}` : '#/catalog';
  };

  const count = page.items.length;
  app.replaceChildren(frag(`
    <section class="wrap band band--tight">
      <div class="results-head">
        <h1>The catalog</h1>
        <p class="faint">${count ? `${plural(count, 'title')} on this page` : 'No titles match'}</p>
      </div>

      <div class="filters" role="group" aria-label="Filter the catalog">
        <a class="chip" href="${qs({ genre: null })}" ${genre ? '' : 'aria-pressed="true"'}>All categories</a>
        ${GENRES.map((g) => `<a class="chip" href="${qs({ genre: g })}" ${genre === g ? 'aria-pressed="true"' : ''}>${esc(GENRE_TITLE[g])}</a>`).join('')}
      </div>
      <div class="filters" role="group" aria-label="Branch and order">
        <span class="label">Branch</span>
        <a class="chip" href="${qs({ location_id: null })}" ${locationId ? '' : 'aria-pressed="true"'}>All</a>
        ${branches.items.map((b) => `<a class="chip" href="${qs({ location_id: b.id })}" ${locationId === b.id ? 'aria-pressed="true"' : ''}>${esc(b.name)}</a>`).join('')}
        <span class="label" style="margin-inline-start:auto">Order</span>
        <a class="chip" href="${qs({ sort: '-create_time' })}" ${sort === '-create_time' ? 'aria-pressed="true"' : ''}>Accessioned</a>
        <a class="chip" href="${qs({ sort: 'title' })}" ${sort === 'title' ? 'aria-pressed="true"' : ''}>Title</a>
        <a class="chip" href="${qs({ sort: 'author' })}" ${sort === 'author' ? 'aria-pressed="true"' : ''}>Author</a>
        <a class="chip" href="${qs({ sort: 'year' })}" ${sort === 'year' ? 'aria-pressed="true"' : ''}>Year</a>
      </div>

      ${count
    ? `<ul class="grid">${page.items.map(card).join('')}</ul>`
    : `<div class="empty"><h3>Nothing here yet</h3><p>No titles match those filters. <a href="#/catalog">Clear them</a> and try again.</p></div>`}

      ${page.next ? `<div class="pager"><a class="button button--quiet" href="${qs({ cursor: page.next })}">More titles</a></div>` : ''}
    </section>
  `));
  wireSearch(app);
}

async function searchView(params) {
  const query = params.searchParams;
  const text = query.get('text') ?? '';
  const genre = query.get('genre');
  const availableOnly = query.get('available_only') === 'true';
  const sort = query.get('sort') ?? 'relevance';
  if (!text.trim()) return homeView();

  const page = await api.search({ text, genre, available_only: availableOnly, sort, limit: 24 });

  const qs = (patch) => {
    const next = new URLSearchParams(query);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) next.delete(k);
      else next.set(k, v);
    }
    next.delete('cursor');
    return `#/search?${next.toString()}`;
  };

  app.replaceChildren(frag(`
    <section class="wrap band band--tight">
      <div class="results-head">
        <h1>Results for &ldquo;${esc(text)}&rdquo;</h1>
        <p class="faint">${plural(page.items.length, 'title')}${page.next ? '+' : ''}</p>
      </div>
      <div style="max-width:38rem">${searchBar(text)}</div>

      <div class="filters" role="group" aria-label="Narrow the search">
        <a class="chip" href="${qs({ genre: null })}" ${genre ? '' : 'aria-pressed="true"'}>All categories</a>
        ${GENRES.map((g) => `<a class="chip" href="${qs({ genre: g })}" ${genre === g ? 'aria-pressed="true"' : ''}>${esc(GENRE_TITLE[g])}</a>`).join('')}
        <a class="chip" href="${qs({ available_only: availableOnly ? null : 'true' })}" ${availableOnly ? 'aria-pressed="true"' : ''}>On the shelf now</a>
      </div>
      <div class="filters" role="group" aria-label="Order results">
        <span class="label">Order</span>
        <a class="chip" href="${qs({ sort: 'relevance' })}" ${sort === 'relevance' ? 'aria-pressed="true"' : ''}>Relevance</a>
        <a class="chip" href="${qs({ sort: 'title' })}" ${sort === 'title' ? 'aria-pressed="true"' : ''}>Title</a>
        <a class="chip" href="${qs({ sort: 'year' })}" ${sort === 'year' ? 'aria-pressed="true"' : ''}>Year</a>
        <a class="chip" href="${qs({ sort: '-create_time' })}" ${sort === '-create_time' ? 'aria-pressed="true"' : ''}>Accessioned</a>
      </div>

      ${page.items.length
    ? `<ul class="grid">${page.items.map(card).join('')}</ul>`
    : `<div class="empty"><h3>Nothing found</h3><p>No title matches every word you searched for. Try fewer words, or <a href="#/catalog">browse the catalog</a>.</p></div>`}

      ${page.next ? `<div class="pager"><a class="button button--quiet" href="${qs({ cursor: page.next })}">More results</a></div>` : ''}
    </section>
  `));
  wireSearch(app);
}

// --- book page ------------------------------------------------------------

async function bookView(id) {
  const book = await api.book(id);
  const [reviews, mine] = await Promise.all([
    api.reviews({ book_id: id, limit: 12 }),
    member ? api.myReservations().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
  ]);
  const claim = mine.items.find((r) => r.book.id === id && r.status !== 'RETURNED' && r.status !== 'RELEASED');
  const myReview = reviews.items.find((r) => member && r.member.id === member.id);

  app.replaceChildren(frag(`
    <section class="wrap">
      <div class="book">
        <aside class="plate" aria-label="Shelf record">
          <div>
            <span class="label">${esc(GENRE_TITLE[book.genre] ?? book.genre)}</span>
            <p class="plate__mark" style="margin-block-start:var(--s-3)">${esc(book.shelf_mark)}</p>
            <p class="plate__author">${esc(book.location.name)}</p>
          </div>
          <div>
            <div class="plate__rule"></div>
            <dl class="plate__facts">
              <div><dt>Copies</dt><dd>${book.copies}</dd></div>
              <div><dt>On the shelf</dt><dd>${book.available_copies}</dd></div>
              <div><dt>Waiting</dt><dd>${book.waiting}</dd></div>
              ${book.rating != null ? `<div><dt>Rated</dt><dd>${book.rating.toFixed(1)} / 5</dd></div>` : ''}
            </dl>
            <div class="plate__rule"></div>
            <span class="label">${esc(book.publisher || 'Publisher not recorded')}</span>
          </div>
        </aside>

        <div>
          <header class="book__head">
            <span class="label">${esc(GENRE_TITLE[book.genre] ?? book.genre)}</span>
            <h1 style="margin-block-start:var(--s-2)">${esc(book.title)}</h1>
            <p class="book__byline">${esc(book.author)}</p>
            ${book.rating != null
    ? `<p class="rating" style="margin-block-start:var(--s-3)">
          <span class="rating__value">${book.rating.toFixed(1)}</span>
          <span><span class="review__stars">${stars(book.rating)}</span>
          <span class="faint"> · ${plural(book.review_count, 'review')}</span></span>
        </p>`
    : `<p class="faint" style="margin-block-start:var(--s-3)">No reviews yet</p>`}
          </header>

          <dl class="book__facts">
            <div class="fact"><dt>Published</dt><dd>${year(book.year)}</dd></div>
            <div class="fact"><dt>Language</dt><dd>${esc(book.language || 'Not recorded')}</dd></div>
            <div class="fact"><dt>Copies</dt><dd>${bookStateText(book)}</dd></div>
          </dl>

          <div class="book__description"><p>${esc(book.description)}</p>
            ${book.source_url ? `<p class="faint" style="font-size:0.85rem;margin-block-start:var(--s-2)">Catalog record: <a href="${esc(book.source_url)}" rel="noopener">Internet Archive</a></p>` : ''}
          </div>

          ${loanBlock(book, claim)}

          ${reviewsBlock(book, reviews.items, myReview)}
        </div>
      </div>
    </section>
  `));

  wireLoan(book, claim);
  wireReview(book, myReview);
}

function loanBlock(book, claim) {
  if (!member) {
    return `
      <div class="loan">
        <h2>${book.available_copies > 0 ? 'Borrow this title' : 'Join the queue'}</h2>
        <p>${book.available_copies > 0
    ? `${bookStateText(book)}. Members may borrow for ${21} days at a time.`
    : `${bookStateText(book)}. Members sign in to take a place in the queue.`}</p>
        <div class="loan__actions">
          <a class="button" href="#/sign-in?next=${encodeURIComponent(`/books/${book.id}`)}">Sign in to borrow</a>
          <a class="button button--quiet" href="#/join">Join the library</a>
        </div>
      </div>
    `;
  }

  if (claim) {
    if (claim.status === 'READY') {
      return `
        <div class="loan">
          <span class="loan__status loan__status--ready">Ready to collect</span>
          <h2 style="margin-block-start:var(--s-1)">A copy is waiting at ${esc(book.location.name)}</h2>
          <p>Collect by ${date(claim.expires_at)}. After that the copy passes to the next member in line.</p>
          <div class="loan__actions">
            <button class="button" data-collect="${esc(claim.id)}">I have collected it</button>
            <button class="button button--quiet" data-cancel="${esc(claim.id)}">Release my copy</button>
          </div>
        </div>
      `;
    }
    if (claim.status === 'ON_LOAN') {
      const overdue = claim.due_at && new Date(claim.due_at) < new Date();
      return `
        <div class="loan">
          <span class="loan__status ${overdue ? 'loan__status--queued' : 'loan__status--loan'}">${overdue ? 'Overdue' : 'On loan to you'}</span>
          <h2 style="margin-block-start:var(--s-1)">Due ${date(claim.due_at)}</h2>
          <p>${claim.renewals > 0 ? `Renewed ${plural(claim.renewals, 'time')}. ` : ''}Borrowed for 21 days; two renewals are allowed unless another member is waiting.</p>
          <div class="loan__actions">
            <button class="button" data-renew="${esc(claim.id)}">Renew for 21 days</button>
            <button class="button button--quiet" data-return="${esc(claim.id)}">Return this copy</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="loan">
        <span class="loan__status loan__status--queued">In the queue</span>
        <h2 style="margin-block-start:var(--s-1)">You are ${ordinal(claim.position ?? 1)} in line</h2>
        <p>${book.waiting > 1 ? `${plural(book.waiting, 'member')} are waiting for this title. ` : ''}We will hold a copy for four days when one comes back.</p>
        <div class="loan__actions">
          <button class="button button--quiet" data-cancel="${esc(claim.id)}">Leave the queue</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="loan">
      <h2>${book.available_copies > 0 ? 'Borrow this title' : 'Join the queue'}</h2>
      <p>${book.available_copies > 0
    ? `${bookStateText(book)}. Collect it at the ${esc(book.location.name)} desk; the loan runs 21 days.`
    : `${bookStateText(book)}. You will be told when a copy is held for you.`}</p>
      <div class="loan__actions">
        <button class="button" data-reserve="${esc(book.id)}">${book.available_copies > 0 ? 'Borrow a copy' : 'Join the queue'}</button>
      </div>
    </div>
  `;
}

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};

function reviewsBlock(book, items, myReview) {
  const body = items.length
    ? items.map((r) => `
        <article class="review">
          <div class="review__head">
            <span class="review__member">${esc(r.member.display_name)}</span>
            <span class="review__stars" aria-label="${r.rating} of 5">${stars(r.rating)}</span>
            <span class="faint">${date(r.create_time)}</span>
          </div>
          <p class="review__body">${esc(r.body)}</p>
        </article>
      `).join('')
    : '<p class="faint" style="padding-block:var(--s-3)">No reviews yet. Yours would be the first.</p>';

  const form = !member
    ? `<p class="faint" style="margin-block-start:var(--s-3)"><a href="#/sign-in">Sign in</a> to review this title.</p>`
    : `
      <form class="form" data-review-form style="margin-block-start:var(--s-4)">
        <h3>${myReview ? 'Your review' : 'Write a review'}</h3>
        <div class="field">
          <label for="rating">Rating</label>
          <div class="stars-input" id="rating" role="group" aria-label="Rating out of five">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-pressed="${myReview ? n <= myReview.rating : false}" aria-label="${n} of 5">★</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="review-body">Review</label>
          <textarea id="review-body" name="body" minlength="20" maxlength="1200" required
            placeholder="At least 20 characters on the copy, the text, or the reading.">${myReview ? esc(myReview.body) : ''}</textarea>
          <span class="field__hint">20–1200 characters.</span>
        </div>
        <div class="form__foot">
          <button class="button" type="submit">${myReview ? 'Save review' : 'Post review'}</button>
          ${myReview ? '<button class="button--link" type="button" data-delete-review>Delete review</button>' : ''}
        </div>
      </form>
    `;

  return `
    <section class="reviews">
      <div class="results-head"><h2>Reviews</h2></div>
      ${body}
      ${form}
    </section>
  `;
}

// --- account --------------------------------------------------------------

async function accountView() {
  if (!member) {
    location.hash = `#/sign-in?next=${encodeURIComponent('/account')}`;
    return;
  }
  const [reservations, myReviews] = await Promise.all([
    api.myReservations(),
    api.reviews({ member_id: member.id, limit: 40 }),
  ]);
  const mine = reservations.items;
  const active = mine.filter((r) => r.status === 'READY' || r.status === 'ON_LOAN');
  const queued = mine.filter((r) => r.status === 'QUEUED');
  const past = mine.filter((r) => r.status === 'RETURNED' || r.status === 'RELEASED');

  const reviewSection = myReviews.items;

  app.replaceChildren(frag(`
    <section class="wrap">
      <header class="account__head">
        <div>
          <span class="label">Member ${esc(member.id)}</span>
          <h1 style="margin-block-start:var(--s-1)">${esc(member.display_name)}</h1>
          <p class="muted">${esc(member.email)} · joined ${date(member.joined_at)}</p>
        </div>
        <button class="button button--quiet" data-sign-out>Sign out</button>
      </header>

      <section class="band band--tight">
        <div class="results-head"><h2>With you now</h2><p class="faint">${plural(active.length, 'title')} on loan or ready</p></div>
        ${active.length ? `<ul class="account__list">${active.map(hold).join('')}</ul>` : '<div class="empty"><p>Nothing is out on loan. <a href="#/catalog">Find something to read.</a></p></div>'}
      </section>

      <section class="band band--tight">
        <div class="results-head"><h2>In the queue</h2><p class="faint">${plural(queued.length, 'title')} waiting</p></div>
        ${queued.length ? `<ul class="account__list">${queued.map(hold).join('')}</ul>` : '<div class="empty"><p>You are not waiting for anything.</p></div>'}
      </section>

      ${reviewSection.length ? `
        <section class="band band--tight">
          <div class="results-head"><h2>Your reviews</h2></div>
          ${reviewSection.map((r) => `
            <article class="review">
              <div class="review__head">
                <a class="review__member" href="#/books/${esc(r.book.id)}">${esc(r.book.title)}</a>
                <span class="review__stars">${stars(r.rating)}</span>
                <span class="faint">${date(r.create_time)}</span>
              </div>
              <p class="review__body">${esc(r.body)}</p>
            </article>
          `).join('')}
        </section>
      ` : ''}

      ${past.length ? `
        <section class="band band--tight">
          <div class="results-head"><h2>History</h2></div>
          <ul class="account__list">
            ${past.slice(0, 20).map((r) => `
              <li class="hold">
                <div>
                  <p class="hold__title"><a href="#/books/${esc(r.book.id)}">${esc(r.book.title)}</a></p>
                  <p class="hold__by">${esc(r.book.author)}</p>
                </div>
                <span class="hold__state hold__state--loan">${esc(STATUS_TITLE[r.status])}</span>
                <span class="hold__due">${date(r.create_time)}</span>
              </li>
            `).join('')}
          </ul>
        </section>
      ` : ''}
    </section>
  `));

  $('[data-sign-out]', app).addEventListener('click', async () => {
    await attempt(() => api.signOut());
    member = null;
    announce('Signed out.');
    location.hash = '#/';
    await loadSession();
  });
  wireHolds();
}

function hold(r) {
  const state = r.status === 'READY'
    ? `<span class="hold__state hold__state--ready">Ready · collect by ${date(r.expires_at)}</span>`
    : r.status === 'ON_LOAN'
      ? `<span class="hold__state hold__state--loan">On loan · due ${date(r.due_at)}${r.renewals ? ` · renewed ${r.renewals}×` : ''}</span>`
      : `<span class="hold__state hold__state--queued">${r.position ? `${ordinal(r.position)} in line` : 'In the queue'}</span>`;

  const actions = r.status === 'READY'
    ? `<button class="button button--quiet" data-collect="${esc(r.id)}">Collect</button><button class="button--link" data-cancel="${esc(r.id)}">Release</button>`
    : r.status === 'ON_LOAN'
      ? `<button class="button button--quiet" data-renew="${esc(r.id)}">Renew</button><button class="button--link" data-return="${esc(r.id)}">Return</button>`
      : `<button class="button--link" data-cancel="${esc(r.id)}">Leave queue</button>`;

  return `
    <li class="hold">
      <div>
        <p class="hold__title"><a href="#/books/${esc(r.book.id)}">${esc(r.book.title)}</a></p>
        <p class="hold__by">${esc(r.book.author)} · ${esc(r.book.shelf_mark)}</p>
      </div>
      <div>${state}</div>
      <div class="hold__actions">${actions}</div>
    </li>
  `;
}

// --- sign in / join -------------------------------------------------------

let signInError = '';
// What the member last typed, kept across the error re-render so a retry only
// needs the field they got wrong.
let signInDraft = { display_name: '', email: '' };

function authView(kind, params) {
  const next = params.searchParams.get('next') ?? '/account';
  const joining = kind === 'join';
  app.replaceChildren(frag(`
    <section class="wrap band">
      <form class="form" data-auth-form>
        <span class="label">${joining ? 'Membership' : 'Members'}</span>
        <h1>${joining ? 'Join the library' : 'Sign in'}</h1>
        <p class="muted">${joining
    ? 'Membership is free. Five branches, and every title in the catalog.'
    : 'Use the email address on your account.'}</p>
        ${signInError ? `<p class="form__error" role="alert">${esc(signInError)}</p>` : ''}
        ${joining ? `
          <div class="field">
            <label for="name">Name</label>
            <input id="name" name="display_name" autocomplete="name" required maxlength="80"
              value="${esc(signInDraft.display_name)}">
          </div>` : ''}
        <div class="field">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" required
            value="${esc(signInDraft.email)}">
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required
            autocomplete="${joining ? 'new-password' : 'current-password'}"
            ${joining ? 'minlength="10"' : ''}>
          ${joining ? '<span class="field__hint">At least 10 characters.</span>' : ''}
        </div>
        <div class="form__foot">
          <button class="button" type="submit">${joining ? 'Create account' : 'Sign in'}</button>
          ${joining
    ? '<a class="button--link" href="#/sign-in">I already have an account</a>'
    : '<a class="button--link" href="#/join">Join the library</a>'}
        </div>
        ${joining ? '' : '<p class="field__hint">Demo account: eleanor@vellum.test · rare-books</p>'}
      </form>
    </section>
  `));

  $('[data-auth-form]', app).addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const button = $('button[type=submit]', event.currentTarget);
    button.disabled = true;
    signInError = '';
    let result;
    signInDraft = {
      display_name: data.get('display_name')?.toString() ?? '',
      email: data.get('email')?.toString() ?? '',
    };
    try {
      result = await (joining
        ? api.join({
          display_name: data.get('display_name').toString(),
          email: data.get('email').toString(),
          password: data.get('password').toString(),
        })
        : api.signIn({
          email: data.get('email').toString(),
          password: data.get('password').toString(),
        }));
    } catch (err) {
      // The reason belongs in the form, next to the fields it concerns.
      signInError = errorText(err);
      return authView(kind, params);
    } finally {
      button.disabled = false;
    }
    member = result;
    signInDraft = { display_name: '', email: '' };
    await loadSession();
    announce(joining ? 'Welcome to Vellum.' : `Welcome back, ${result.display_name.split(' ')[0]}.`);
    location.hash = `#${next}`;
  });
}

// --- branches -------------------------------------------------------------

async function branchesView() {
  const branches = await api.locations();
  const [lead, ...rest] = branches.items;
  // Each branch shows one title from its own shelves, so the list reads like
  // a set of rooms rather than a table of addresses.
  // One title per branch, chosen from the middle of its own shelf so the five
  // rooms do not all quote the same alphabetically-first book.
  const samples = await Promise.all(branches.items.map((b) => api.listBooks({
    location_id: b.id, sort: '-create_time', limit: 3,
  }).catch(() => ({ items: [] }))));

  app.replaceChildren(frag(`
    <section class="wrap band">
      <div class="results-head">
        <h1>Five rooms</h1>
        <p class="faint">Each branch keeps its own shelves and lends its own copies.</p>
      </div>

      <article class="branch-feature">
        <div>
          <span class="label">${plural(lead.titles, 'title')}</span>
          <h2 style="margin-block-start:var(--s-1)">${esc(lead.name)}</h2>
          <p class="muted" style="margin-block-start:var(--s-2)">${esc(lead.address)}</p>
          <p class="muted">${esc(lead.hours)}</p>
          ${samples[0]?.items[0] ? `<p style="margin-block-start:var(--s-3)">Recently shelved: <em>${esc(samples[0].items[0].title)}</em>, ${esc(samples[0].items[0].author)}.</p>` : ''}
          <p style="margin-block-start:var(--s-3)"><a class="button button--quiet" href="#/catalog?location_id=${esc(lead.id)}">Browse ${esc(lead.name)}</a></p>
        </div>
      </article>

      <div class="branches">
        ${rest.map((b, i) => `
          <article class="branch">
            <h3><a href="#/catalog?location_id=${esc(b.id)}">${esc(b.name)}</a></h3>
            <span class="label">${plural(b.titles, 'title')}</span>
            <p>${esc(b.address)}<br>${esc(b.hours)}</p>
            ${samples[i + 1]?.items[0] ? `<p class="faint" style="font-size:0.9rem">Recently shelved: <em>${esc(samples[i + 1].items[0].title)}</em></p>` : ''}
          </article>
        `).join('')}
      </div>
    </section>
  `));
}

async function notFoundView() {
  app.replaceChildren(frag(`
    <section class="wrap band">
      <h1>Not found</h1>
      <p class="muted" style="margin-block-start:var(--s-2)">That page is not part of the library. <a href="#/">Return to the entrance.</a></p>
    </section>
  `));
}

// ---------------------------------------------------------------------------
// Actions on a book or a hold

function wireLoan(book, claim) {
  const reserve = $('[data-reserve]', app);
  if (reserve) {
    reserve.addEventListener('click', async () => {
      reserve.disabled = true;
      const result = await attempt(() => api.reserve(book.id));
      reserve.disabled = false;
      if (!result) return;
      announce({
        ON_LOAN: 'Borrowed. The loan runs 21 days.',
        READY: 'A copy is held for you at the desk.',
      }[result.status] ?? `You are ${ordinal(result.position ?? 1)} in line.`);
      await bookView(book.id);
    });
  }
  $('[data-collect]', app)?.addEventListener('click', (e) => act(e, () => api.collect(e.target.dataset.collect), 'Collected. The loan runs 21 days.', () => bookView(book.id)));
  $('[data-renew]', app)?.addEventListener('click', (e) => act(e, () => api.renew(e.target.dataset.renew), 'Renewed for 21 days.', () => bookView(book.id)));
  $('[data-return]', app)?.addEventListener('click', (e) => act(e, () => api.returnLoan(e.target.dataset.return), 'Returned. Thank you.', () => bookView(book.id)));
  $('[data-cancel]', app)?.addEventListener('click', (e) => act(e, () => api.cancel(e.target.dataset.cancel), 'Released.', () => bookView(book.id)));
}

function wireHolds() {
  $('[data-collect]', app)?.addEventListener('click', (e) => act(e, () => api.collect(e.target.dataset.collect), 'Collected. The loan runs 21 days.', () => accountView()));
  $('[data-renew]', app)?.addEventListener('click', (e) => act(e, () => api.renew(e.target.dataset.renew), 'Renewed for 21 days.', () => accountView()));
  $('[data-return]', app)?.addEventListener('click', (e) => act(e, () => api.returnLoan(e.target.dataset.return), 'Returned. Thank you.', () => accountView()));
  $('[data-cancel]', app)?.addEventListener('click', (e) => act(e, () => api.cancel(e.target.dataset.cancel), 'Released.', () => accountView()));
}

async function act(event, action, message, rerender) {
  event.target.disabled = true;
  const result = await attempt(action);
  event.target.disabled = false;
  if (!result) return;
  announce(message);
  await rerender();
}

function wireReview(book, myReview) {
  const form = $('[data-review-form]', app);
  if (!form) return;
  let rating = myReview?.rating ?? 0;
  $$('[data-star]', form).forEach((button) => {
    button.addEventListener('click', () => {
      rating = Number(button.dataset.star);
      $$('[data-star]', form).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.star) <= rating)));
    });
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = new FormData(form).get('body').toString();
    if (!rating) return announce('Choose a rating from one to five.', 'error');
    const result = await attempt(() => (myReview
      ? api.updateReview(myReview.id, { rating, body })
      : api.createReview({ book_id: book.id, rating, body })));
    if (!result) return;
    announce(myReview ? 'Review saved.' : 'Review posted.');
    await bookView(book.id);
  });
  $('[data-delete-review]', form)?.addEventListener('click', async () => {
    const result = await attempt(() => api.deleteReview(myReview.id));
    if (result === undefined) return;
    announce('Review deleted.');
    await bookView(book.id);
  });
}

// ---------------------------------------------------------------------------
// Router

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, queryString] = raw.split('?');
  const segments = path.split('/').filter(Boolean);
  return { segments, searchParams: new URLSearchParams(queryString ?? '') };
}

let current = 0;

async function render() {
  const run = ++current;
  const { segments, searchParams } = parseRoute();
  markNav();
  const [first, second] = segments;
  try {
    if (!first) await homeView();
    else if (first === 'catalog') await catalogView({ searchParams });
    else if (first === 'search') await searchView({ searchParams });
    else if (first === 'books' && second) await bookView(second);
    else if (first === 'account') await accountView();
    else if (first === 'sign-in') { signInError = ''; await authView('sign-in', { searchParams }); }
    else if (first === 'join') { signInError = ''; await authView('join', { searchParams }); }
    else if (first === 'branches') await branchesView({ searchParams });
    else await notFoundView();
    if (run !== current) return;
    window.scrollTo({ top: 0 });
  } catch (err) {
    if (run !== current) return;
    const detail = errorText(err);
    app.replaceChildren(frag(`
      <section class="wrap band">
        <h1>That did not open</h1>
        <p class="muted" style="margin-block-start:var(--s-2)">${esc(detail)}</p>
        <p style="margin-block-start:var(--s-3)"><a class="button--link" href="#/">Return to the entrance</a></p>
      </section>
    `));
  }
}

window.addEventListener('hashchange', render);

// Boot: load the session once, then render, so the header is correct on the
// first paint of every page.
(async () => {
  signInError = '';
  await loadSession();
  await render();
})();
