const { esc, fmtDate, dueLabel, stars, approxDate, plural } = require('./helpers');

const SUBJECT_COLORS = {
  'Cartography': '#6b5a3e', 'Botany': '#4c5b4b', 'Astronomy': '#2f3a4e',
  'Alchemy': '#5d3a4e', 'Literature': '#5a2e2e', 'History': '#7a452c',
  'Lexicography': '#4a4438', 'Ornithology': '#3d4e5c', 'Philosophy': '#44422f',
  'Archaeology': '#4e4136', 'Natural History': '#3f4e3a', 'Trade & Commerce': '#4e4636',
  'Music': '#3d3a5c', 'Medicine': '#56383a', 'Economics': '#4e4636', 'Physics': '#2f3a4e',
};

function subjectColor(subject) {
  return SUBJECT_COLORS[subject] || '#494736';
}

function spineHtml(subject, cls = 'spine') {
  return `<span class="${cls}" style="--c:${subjectColor(subject)}" title="${esc(subject)}"></span>`;
}

function starsHtml(rating, max = 5) {
  const r = Math.round(rating || 0);
  let out = '';
  for (let i = 1; i <= max; i++) {
    out += i <= r ? '<span class="filled">★</span>' : '<span class="empty">☆</span>';
  }
  return `<span class="stars" aria-label="${r} of 5">${out}</span>`;
}

function headerHtml({ active, session }) {
  const nav = [
    ['Catalog', '/catalog', 'catalog'],
    ['Locations', '/locations', 'locations'],
  ];
  const navItems = nav.map(([label, href, key]) =>
    `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`).join('');
  const account = session
    ? `<a href="/account" class="${active === 'account' ? 'active' : ''}">Account</a>
       <span class="sep">·</span>
       <form method="post" action="/logout" style="display:inline">
         <button type="submit" class="btn quiet" style="border:none;color:var(--ink-soft);font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:600;padding:6px 0">Sign out</button>
       </form>`
    : `<a href="/login" class="${active === 'login' ? 'active' : ''}">Sign in</a>
       <span class="sep">·</span>
       <a href="/register">Join</a>`;
  return `<header class="site">
    <div class="wrap">
      <a class="wordmark" href="/"><span class="mark">A</span>The Athenaeum</a>
      <nav class="site" aria-label="Primary">${navItems}<span class="sep">·</span>${account}</nav>
    </div>
  </header>`;
}

function footerHtml(stats) {
  return `<footer class="site">
    <div class="wrap">
      <span>The Athenaeum — a private library</span>
      <span>${stats.books.toLocaleString()} titles · ${stats.locations} reading rooms · Est. MMXXVI</span>
    </div>
  </footer>`;
}

function layout({ title, body, active, session, description, stats }) {
  const fullTitle = title === 'The Athenaeum' ? title : `${title} — The Athenaeum`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || 'A private library for rare books.')}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23252219'/%3E%3Cpath d='M8 9h6.5v14H8zM17.5 9H24v14h-6.5z' fill='%23f3efe6'/%3E%3C/svg%3E">
<link rel="stylesheet" href="/static/app.css">
</head>
<body>
${headerHtml({ active, session })}
<main>${body}</main>
${footerHtml(stats)}
</body>
</html>`;
}

/* ---------- Home  ---------- */

function homeBody({ stats, recentReviews, recentBooks }) {
  const recentBooksHtml = recentBooks.map((b) => `
    <a class="row" href="/books/${b.id}" style="text-decoration:none">
      ${spineHtml(b.subject)}
      <div>
        <div class="row-title">${esc(b.title)}</div>
        <div class="row-meta">${esc(b.author)}<span class="sep">·</span>${esc(b.year < 0 ? `${Math.abs(b.year)} BC` : b.year)}<span class="sep">·</span>${esc(b.subject)}</div>
      </div>
      <span class="faint mono" style="font-size:11px;white-space:nowrap">${esc(approxDate(b.created_at))}</span>
    </a>`).join('');

  const reviewsHtml = recentReviews.map((r) => `
    <div class="review">
      <span class="who">${esc(r.username)}</span>
      <span class="who">${starsHtml(r.rating)}</span>
      <p class="body">“${esc(r.body)}”</p>
      <a class="who" href="/books/${r.book_id}" style="text-decoration:none;grid-column:1/-1">${esc(r.title)}</a>
    </div>`).join('');

  return `<section class="hero">
    <div class="wrap">
      <span class="eyebrow">A private library</span>
      <h1>A quiet home for rare books.</h1>
      <p class="lead">A small, private library devoted to works beyond the everyday: the first editions, the unusual dates, the titles that wait in the stacks for the right reader.</p>
      <div class="meta">
        <div class="stat"><div class="num">${stats.books.toLocaleString()}</div><div class="label">Titles</div></div>
        <div class="stat"><div class="num">${stats.available.toLocaleString()}</div><div class="label">Copies available</div></div>
        <div class="stat"><div class="num">${stats.active.toLocaleString()}</div><div class="label">On loan</div></div>
        <div class="stat"><div class="num">${stats.members.toLocaleString()}</div><div class="label">Members</div></div>
        <div class="stat"><div class="num">${stats.locations}</div><div class="label">Reading rooms</div></div>
      </div>
    </div>
  </section>
  <section class="block">
    <div class="wrap">
      <div class="block-head"><h2>Recent additions</h2><a class="more" href="/catalog?sort=newest">Browse the catalog →</a></div>
      ${recentBooksHtml}
    </div>
  </section>
  <section class="block">
    <div class="wrap">
      <div class="block-head"><h2>From the shelves</h2><a class="more" href="/locations">All locations →</a></div>
      <div class="reviews-list">${reviewsHtml}</div>
    </div>
  </section>`;
}

/* ---------- Catalog  ---------- */

function bookRowHtml(b, session) {
  return `<a class="row" href="/books/${b.id}" style="text-decoration:none">
    ${spineHtml(b.subject)}
    <div>
      <div class="row-title">${esc(b.title)}</div>
      <div class="row-meta">${esc(b.author)}<span class="sep">·</span>${esc(b.year < 0 ? `${Math.abs(b.year)} BC` : b.year)}<span class="sep">·</span>${esc(b.subject)}</div>
    </div>
    <div class="row-status" style="text-align:right">
      ${b.copies_available > 0
        ? `<span class="badge green"><span class="dot"></span>${b.copies_available} available</span>`
        : b.queued > 0
          ? `<span class="badge warn"><span class="dot"></span>${esc(plural(b.queued, 'queued request', 'queued requests'))}</span>`
          : `<span class="badge warn"><span class="dot"></span>All copies out</span>`}
    </div>
  </a>`;
}

function catalogBody({ rows, total, q, subject, locationId, sort, subjects, locations, page, pages, session }) {
  const subjectOptions = subjects.map((s) =>
    `<option value="${esc(s.subject)}" ${subject === s.subject ? 'selected' : ''}>${esc(s.subject)} (${s.n})</option>`).join('');
  const locationOptions = locations.map((l) =>
    `<option value="${l.id}" ${String(locationId) === String(l.id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  const sortOptions = [
    ['relevance', 'Relevance'], ['newest', 'Newest'], ['title', 'Title A–Z'], ['oldest', 'Oldest'],
  ].map(([v, label]) =>
    `<option value="${v}" ${sort === v ? 'selected' : ''}>${label}</option>`).join('');

  const u = (p) => new URLSearchParams({ q: q || '', subject: subject || '', location: locationId || '', sort: sort || 'relevance', page: String(p) }).toString();

  const pagination = pages > 1 ? `
    <nav class="pagination" style="display:flex;gap:10px;justify-content:space-between;align-items:center;padding:22px 0">
      ${page > 1 ? `<a class="btn quiet" href="/catalog?${u(page - 1)}">← Previous</a>` : '<span></span>'}
      <span class="muted" style="font-size:13px;font-family:var(--sans)">Page ${page} of ${pages}</span>
      ${page < pages ? `<a class="btn quiet" href="/catalog?${u(page + 1)}">Next →</a>` : '<span></span>'}
    </nav>` : '';

  const rowsHtml = rows.length
    ? rows.map((r) => bookRowHtml(r, session)).join('')
    : `<div class="center" style="padding:80px 0"><p class="muted" style="font-size:1.1rem">No titles found.</p><p class="muted" style="font-size:.95rem">Try a different word, or clear the filters.</p></div>`;

  return `<div class="wrap">
    <div class="page-title">
      <span class="eyebrow">The Catalog</span>
      <h1>${esc(q ? `Results for “${q}”` : 'Every title')}</h1>
      <p class="sub">${total.toLocaleString()} ${total === 1 ? 'title' : 'titles'} in the collection, across ${locations.length} reading rooms.</p>
      <form class="catalog-controls" action="/catalog" method="get">
        <div class="field"><label for="q">Search</label><input class="search-input" id="q" type="search" name="q" value="${esc(q || '')}" placeholder="Title, author, subject…" autocomplete="off"></div>
        <div class="field"><label for="subject">Subject</label><select id="subject" name="subject"><option value="">All subjects</option>${subjectOptions}</select></div>
        <div class="field"><label for="location">Location</label><select id="location" name="location"><option value="">Any location</option>${locationOptions}</select></div>
        <div class="field"><label for="sort">Sort</label><select id="sort" name="sort">${sortOptions}</select></div>
        <button class="btn" type="submit">Search</button>
      </form>
    </div>
    <div class="results-head"><span class="count">${rows.length} shown</span></div>
    ${rowsHtml}
    ${pagination}
  </div>`;
}

/* ---------- Locations  ---------- */

function locationsBody({ locations }) {
  const cards = locations.map((l) => `
    <a class="location-card" href="/locations/${l.id}">
      <span class="code">${esc(l.code)}</span>
      <h3>${esc(l.name)}</h3>
      <p>${esc(l.description)}</p>
      <div class="stats">
        <span><span class="n">${l.books.toLocaleString()}</span> titles</span>
        <span><span class="n">${l.available.toLocaleString()}</span> available</span>
        <span><span class="n">${l.copies_total.toLocaleString()}</span> copies</span>
      </div>
    </a>`).join('');
  return `<div class="wrap">
    <div class="page-title">
      <span class="eyebrow">Multiple locations</span>
      <h1>Reading rooms</h1>
      <p class="sub">Each copy lives somewhere specific and is accounted for there.</p>
    </div>
    <div class="locations-grid">${cards}</div>
  </div>`;
}

function locationBody({ location, rows }) {
  const rowsHtml = rows.length
    ? rows.map((r) => bookRowHtml(r, null)).join('')
    : `<div class="center" style="padding:72px 0"><p class="muted">Nothing is stored here yet.</p></div>`;
  return `<div class="wrap">
    <div class="page-title">
      <span class="eyebrow">${esc(location.code)}</span>
      <h1>${esc(location.name)}</h1>
      <p class="sub">${esc(location.description)}</p>
      <div class="book-meta" style="margin-top:20px">
        <span><strong style="color:var(--ink)">${location.books.toLocaleString()}</strong> titles</span>
        <span class="sep">·</span>
        <span><strong style="color:var(--ink)">${location.copies_total.toLocaleString()}</strong> copies</span>
        <span class="sep">·</span>
        <span><strong style="color:var(--ink)">${location.available.toLocaleString()}</strong> available</span>
      </div>
    </div>
    <div class="results-head"><span class="count">Titles stored here</span></div>
    ${rowsHtml}
  </div>`;
}

/* ---------- Book  ---------- */

function bookBody({ book, session, mine, queuePos, message, error }) {
  const copyRows = book.copies.map((c) => `
    <div class="status-row">
      <span>${esc(c.location_name)}</span>
      ${c.status === 'available'
        ? '<span class="badge green"><span class="dot"></span>Available</span>'
        : '<span class="badge warn"><span class="dot"></span>On loan</span>'}
    </div>`).join('');

  let cta;
  if (!session) {
    cta = `<a class="btn" href="/login" style="width:100%">Sign in to reserve</a>`;
  } else if (mine && mine.status === 'active') {
    cta = `<div class="my-loan"><strong>You have this on loan.</strong><br>Due ${esc(fmtDate(mine.due_at))} (${esc(dueLabel(mine.due_at))}).</div>
      <form method="post" action="/loans/${mine.id}/return" style="margin-top:12px">
        <button class="btn small" type="submit" style="width:100%">Return copy</button>
      </form>`;
  } else if (mine && mine.status === 'queued') {
    cta = `<div class="queue-position"><strong>You are in the queue.</strong><br>Position ${queuePos} in line for this title. You will be notified when a copy is returned.</div>
      <form method="post" action="/loans/${mine.id}/cancel" style="margin-top:12px">
        <button class="btn quiet small" type="submit" style="width:100%">Cancel request</button>
      </form>`;
  } else if (book.copies_available > 0) {
    cta = `<form method="post" action="/books/${book.id}/reserve" style="margin:0">
      <button class="btn" type="submit" style="width:100%">Reserve a copy</button>
    </form>
    <p class="faint" style="font-size:12px;margin-top:10px;text-align:center">${book.copies_available} ${book.copies_available === 1 ? 'copy' : 'copies'} available</p>`;
  } else {
    cta = `<form method="post" action="/books/${book.id}/reserve" style="margin:0">
      <button class="btn" type="submit" style="width:100%">Join the queue</button>
    </form>
    <p class="faint" style="font-size:12px;margin-top:10px;text-align:center">${book.queued || 0} already in line</p>`;
  }

  const reviewForm = session
    ? `<form method="post" action="/books/${book.id}/reviews" style="margin-top:20px">
        <div class="field-row" style="grid-template-columns:130px 1fr;gap:12px;align-items:end">
          <div class="field">
            <label for="rating">Rating</label>
            <select id="rating" name="rating" required>
              <option value="5">5 — Excellent</option>
              <option value="4">4 — Very good</option>
              <option value="3">3 — Good</option>
              <option value="2">2 — Fair</option>
              <option value="1">1 — Poor</option>
            </select>
          </div>
          <div class="field">
            <label for="body">Your notes</label>
            <input id="body" name="body" type="text" placeholder="A few words about the work…" required style="max-width:100%">
          </div>
        </div>
        <button class="btn small" type="submit" style="margin-top:12px">${book.mine_review ? 'Update review' : 'Add review'}</button>
      </form>`
    : `<p class="muted" style="margin-top:20px"><a href="/login">Sign in</a> to add a review.</p>`;

  const reviewsHtml = book.reviews.length
    ? book.reviews.map((r) => `
      <div class="review">
        <span class="who">${esc(r.username)}</span>
        <span class="who">${esc(approxDate(r.created_at))}</span>
        <p class="body">“${esc(r.body)}”</p>
        <div>${starsHtml(r.rating)}</div>
      </div>`).join('')
    : `<p class="muted" style="margin-top:14px">No reviews yet. The first word is yours.</p>`;

  return `<div class="wrap">
    ${message ? `<div class="success-box" style="margin-top:32px">${esc(message)}</div>` : ''}
    ${error ? `<div class="error-box" style="margin-top:32px">${esc(error)}</div>` : ''}
    <div class="book-hero">
      <span class="spine-big" style="--c:${subjectColor(book.subject)}" data-spine="${esc(book.subject.toUpperCase())}"></span>
      <div class="book-title-block">
        <span class="eyebrow">${esc(book.subject)}</span>
        <h1>${esc(book.title)}</h1>
        <p class="author-line">by <em>${esc(book.author)}</em></p>
        <div class="book-meta">
          <span>${esc(book.year < 0 ? `${Math.abs(book.year)} BC` : book.year)}</span>
          <span class="sep">·</span><span>${esc(book.language)}</span>
          <span class="sep">·</span><span>${esc(book.publisher || 'Unknown printer')}</span>
        </div>
      </div>
    </div>
    <div class="book-grid">
      <div class="book-body-col">
        <div class="section">
          <h2>About this work</h2>
          <p class="description">${esc(book.description)}</p>
        </div>
        <div class="section">
          <h2>Reviews</h2>
          <div class="review-summary">
            <div class="big">${book.reviews_avg ? book.reviews_avg.toFixed(1) : '—'}</div>
            <div>
              <div>${starsHtml(book.reviews_avg || 0)}</div>
              <div class="muted" style="font-family:var(--sans);font-size:12px;margin-top:6px">${plural(book.reviews_count, 'review', 'reviews')}${session && book.mine_review ? ' · you have one' : ''}</div>
            </div>
          </div>
          ${reviewsHtml}
          ${reviewForm}
        </div>
      </div>
      <aside class="rail">
        <h3>${esc(book.subject)}</h3>
        ${cta}
        <div class="divider"></div>
        <h3>Copies on the shelf</h3>
        <dl style="margin:2px 0 0">
          ${copyRows}
        </dl>
      </aside>
    </div>
  </div>`;
}

/* ---------- Account  ---------- */

function accountBody({ active, queued, returned, session }) {
  const activeHtml = active.length ? active.map((l) => `
    <div class="loan-card">
      ${spineHtml(l.subject)}
      <div>
        <a class="row-title" href="/books/${l.book_id}" style="text-decoration:none;font-weight:600">${esc(l.title)}</a>
        <div class="meta"><span>${esc(l.author)}</span><span class="sep">·</span><span>Due ${esc(fmtDate(l.due_at))}</span><span class="sep">·</span><span class="faint">${esc(dueLabel(l.due_at))}</span></div>
      </div>
      <div class="actions">
        <form method="post" action="/loans/${l.id}/return" style="display:inline"><button class="btn small secondary" type="submit">Return</button></form>
        <form method="post" action="/loans/${l.id}/renew" style="display:inline"><button class="btn small" type="submit">Renew</button></form>
      </div>
    </div>`).join('')
    : `<div class="center" style="padding:38px 0"><p class="muted">Nothing on loan right now.</p></div>`;

  const queuedHtml = queued.length ? queued.map((l) => `
    <div class="loan-card">
      ${spineHtml(l.subject)}
      <div>
        <div class="row-title">${esc(l.title)}</div>
        <div class="meta"><span>${esc(l.author)}</span><span class="sep">·</span><span>Position ${l.position} in queue</span></div>
      </div>
      <div class="actions">
        <form method="post" action="/loans/${l.id}/cancel" style="display:inline"><button class="btn small secondary" type="submit">Cancel</button></form>
      </div>
    </div>`).join('')
    : `<div class="center" style="padding:38px 0"><p class="muted">No requests waiting.</p></div>`;

  const returnedHtml = returned.length ? returned.map((l) => `
    <div class="loan-card">
      ${spineHtml(l.subject)}
      <div>
        <div class="row-title">${esc(l.title)}</div>
        <div class="meta"><span>Returned ${esc(fmtDate(l.returned_at))}</span></div>
      </div>
      <span class="badge green"><span class="dot"></span>Returned</span>
    </div>`).join('')
    : `<p class="muted" style="padding:28px 0 0">No returns yet.</p>`;

  return `<div class="wrap">
    <div class="page-title">
      <span class="eyebrow">For ${esc(session.username)}</span>
      <h1>My shelf</h1>
      <p class="sub">Everything in your care, and what is waiting for it.</p>
    </div>
    <section class="block" style="padding-top:36px">
      <div class="block-head"><h2>On loan</h2><span class="count" style="font-family:var(--sans);font-size:11px;color:var(--muted);letter-spacing:0.08em;text-transform:uppercase">${active.length}</span></div>
      ${activeHtml}
    </section>
    <section class="block">
      <div class="block-head"><h2>In the queue</h2><span class="count" style="font-family:var(--sans);font-size:11px;color:var(--muted);letter-spacing:0.08em;text-transform:uppercase">${queued.length}</span></div>
      ${queuedHtml}
    </section>
    <section class="block">
      <div class="block-head"><h2>Recent returns</h2></div>
      ${returnedHtml}
    </section>
  </div>`;
}

/* ---------- Auth  ---------- */

function loginBody({ error, notice, session }) {
  return `<div class="wrap">
    <div class="auth-wrap">
      <span class="eyebrow">The Athenaeum</span>
      <h1>Sign in</h1>
      <p class="sub">The library is private. Membership is by application; registration is open to those who are welcome.</p>
      ${error ? `<div class="error-box">${esc(error)}</div>` : ''}
      ${notice ? `<div class="success-box">${esc(notice)}</div>` : ''}
      <form method="post" action="/login">
        <div class="field" style="margin-bottom:16px">
          <label for="identifier">Username or email</label>
          <input id="identifier" name="identifier" type="text" autocomplete="username" required autofocus>
        </div>
        <div class="field" style="margin-bottom:22px">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <button class="btn" type="submit" style="width:100%">Sign in</button>
      </form>
      <p class="muted" style="margin-top:22px;font-size:0.95rem">Not a member? <a href="/register">Apply to join</a>.</p>
    </div>
  </div>`;
}

function registerBody({ error, notice }) {
  return `<div class="wrap">
    <div class="auth-wrap">
      <span class="eyebrow">The Athenaeum</span>
      <h1>Become a member</h1>
      <p class="sub">An account lets you reserve books, see what is on loan, and write a review. Nothing more.</p>
      ${error ? `<div class="error-box">${esc(error)}</div>` : ''}
      ${notice ? `<div class="success-box">${esc(notice)}</div>` : ''}
      <form method="post" action="/register">
        <div class="field" style="margin-bottom:16px">
          <label for="username">Username</label>
          <input id="username" name="username" type="text" autocomplete="username" minlength="3" maxlength="32" required autofocus>
        </div>
        <div class="field" style="margin-bottom:16px">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" required>
        </div>
        <div class="field" style="margin-bottom:22px">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
          <p class="faint" style="margin:8px 0 0;font-family:var(--sans);font-size:11.5px">At least 8 characters.</p>
        </div>
        <button class="btn" type="submit" style="width:100%">Create account</button>
      </form>
      <p class="muted" style="margin-top:22px;font-size:0.95rem">Already a member? <a href="/login">Sign in</a>.</p>
    </div>
  </div>`;
}

function notFoundBody({ q }) {
  return `<div class="wrap">
    <div class="auth-wrap">
      <span class="eyebrow">404</span>
      <h1>Not in the collection.</h1>
      <p class="sub">The page you were looking for is not one we hold. <a href="/">Back to the front door</a>.</p>
    </div>
  </div>`;
}

module.exports = {
  layout, subjectColor, starsHtml, homeBody, catalogBody, bookBody, accountBody,
  locationsBody, locationBody, loginBody, registerBody, notFoundBody,
};
