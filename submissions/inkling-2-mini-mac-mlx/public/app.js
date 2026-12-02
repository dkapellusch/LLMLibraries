const $ = (sel, el = document) => el.querySelector(sel);
const main = document.getElementById('main');
const toastEl = document.getElementById('toast');
const authArea = document.getElementById('auth-area');

let state = { member: null, route: '/', params: {}, query: {} };

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function stars(n, size = '') {
  if (!n) return '<span class="stars">— no ratings yet</span>';
  const full = Math.round(n);
  return `<span class="stars ${size}">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span>`;
}
function reviewLabel(n) {
  if (!n) return '';
  return `${n.toFixed(1)}`;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function initials(name) {
  return name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

// ---------- auth modal ----------
const modal = {
  backdrop: document.getElementById('auth-modal'),
  title: document.getElementById('auth-title'),
  sub: document.getElementById('auth-sub'),
  nameRow: document.getElementById('auth-name-row'),
  name: document.getElementById('auth-name'),
  email: document.getElementById('auth-email'),
  password: document.getElementById('auth-password'),
  submit: document.getElementById('auth-submit'),
  error: document.getElementById('auth-error'),
  altText: document.getElementById('auth-alt-text'),
  altBtn: document.getElementById('auth-toggle'),
  close: document.getElementById('auth-modal-close'),
  form: document.getElementById('auth-form'),
};
let authMode = 'login';
function openAuth(mode = 'login') {
  authMode = mode;
  const isRegister = mode === 'register';
  modal.title.textContent = isRegister ? 'Join the list' : 'Sign in';
  modal.sub.textContent = isRegister ? 'Create your private membership.' : 'Enter your library details.';
  modal.submit.textContent = isRegister ? 'Create account' : 'Sign in';
  modal.altText.textContent = isRegister ? 'Already a member?' : 'New to the list?';
  modal.altBtn.textContent = isRegister ? 'Sign in' : 'Create an account';
  modal.nameRow.hidden = !isRegister;
  modal.error.hidden = true;
  modal.backdrop.hidden = false;
  setTimeout(() => (isRegister ? modal.name : modal.email).focus(), 50);
}
function closeAuth() { modal.backdrop.hidden = true; modal.error.hidden = true; }
modal.close.addEventListener('click', closeAuth);
modal.backdrop.addEventListener('click', (e) => { if (e.target === modal.backdrop) closeAuth(); });
modal.altBtn.addEventListener('click', () => openAuth(authMode === 'login' ? 'register' : 'login'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAuth(); });
modal.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  modal.error.hidden = true;
  const email = modal.email.value.trim();
  const password = modal.password.value;
  const name = modal.name.value.trim();
  try {
    if (authMode === 'register') {
      if (!name) throw new Error('Please tell us your name.');
      const data = await api('/api/register', { method: 'POST', body: { email, password, name } });
      state.member = data.member;
    } else {
      const data = await api('/api/login', { method: 'POST', body: { email, password } });
      state.member = data.member;
    }
    closeAuth();
    renderAuthArea();
    render();
    toast(authMode === 'register' ? 'Welcome to the list' : `Welcome back, ${state.member.name.split(' ')[0]}`);
  } catch (err) {
    modal.error.textContent = err.message;
    modal.error.hidden = false;
  }
});

// ---------- rendering helpers ----------
function coverImg(book, cls = 'cover') {
  return `<img class="${cls}" src="${book.cover}" alt="" loading="lazy">`;
}
function badgeFor(book) {
  if (book.activeReservation) return `<span class="badge available">On your shelf</span>`;
  if (book.myQueuePosition) return `<span class="badge">Queued #${book.myQueuePosition}</span>`;
  if (book.available > 0) return `<span class="badge available">Available</span>`;
  return `<span class="badge">In use</span>`;
}
function bookCard(b) {
  return `<a class="card" href="#/book/${b.id}">
    <span class="cover-wrap">${coverImg(b)}${badgeFor(b)}</span>
    <span class="card-title">${esc(b.title)}</span>
    <span class="card-author">${esc(b.author)}</span>
    <span class="card-meta"><span>${esc(b.genre)}</span><span>${stars(b.rating)}</span></span>
  </a>`;
}
function starsInline(n) {
  if (!n) return '<span class="stars">—</span>';
  const full = Math.round(n);
  return `<span class="stars">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span> <span class="card-meta">${n.toFixed(1)}</span>`;
}

// ---------- routes ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  const params = {};
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  if (parts[0] === 'book' && parts[1]) { params.id = Number(parts[1]); return { route: 'book', params, query }; }
  if (parts[0] === 'shelf') return { route: 'shelf', params, query };
  if (parts[0] === 'locations') return { route: 'locations', params, query };
  return { route: 'catalog', params, query };
}

async function render() {
  const r = parseHash();
  state.route = r.route; state.params = r.params; state.query = r.query;
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === (r.route === 'catalog' ? 'catalog' : r.route)));
  if (r.route === 'book') return renderBook(r.params.id);
  if (r.route === 'shelf') return renderShelf();
  if (r.route === 'locations') return renderLocations();
  return renderCatalog(r.query);
}
window.addEventListener('hashchange', render);
function $$(sel, el = document) { return [...el.querySelectorAll(sel)]; }

// ---------- catalog ----------
async function renderCatalog(query) {
  const q = query.q || '';
  const location = query.location || '';
  const genre = query.genre || '';
  const page = Number(query.page || 1);
  const sort = query.sort || 'title';
  main.innerHTML = `<div class="loading">Opening the catalogue…</div>`;
  const [locations, data] = await Promise.all([
    api('/api/locations'),
    api(`/api/books?q=${encodeURIComponent(q)}&location=${location}&genre=${encodeURIComponent(genre)}&page=${page}&pageSize=24&sort=${sort}`),
  ]);
  const locName = locations.locations.find((l) => String(l.id) === String(location))?.name;
  main.innerHTML = `
    <div class="page-head">
      <p class="kicker">The Catalogue</p>
      <h1>Rare books, gathered</h1>
      <p class="lead">${data.total.toLocaleString()} volumes on the shelves — ${esc(locName || 'all locations')}${genre ? ' · ' + esc(genre) : ''}${q ? ` · “${esc(q)}”` : ''}.</p>
    </div>
    <form class="searchbar" id="searchbar">
      <div class="searchbox">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input id="search-input" type="text" value="${esc(q)}" placeholder="Search titles, authors, genres…" autocomplete="off">
      </div>
      <select class="select" id="genre-select" aria-label="Genre">
        <option value="">All genres</option>
        ${data.genres.map((g) => `<option value="${esc(g)}" ${g === genre ? 'selected' : ''}>${esc(g)}</option>`).join('')}
      </select>
      <select class="select" id="sort-select" aria-label="Sort">
        <option value="title" ${sort === 'title' ? 'selected' : ''}>Title A–Z</option>
        <option value="author" ${sort === 'author' ? 'selected' : ''}>Author A–Z</option>
        <option value="year" ${sort === 'year' ? 'selected' : ''}>Newest first</option>
        <option value="rating" ${sort === 'rating' ? 'selected' : ''}>Highest rated</option>
      </select>
    </form>
    <div class="chips" id="location-chips">
      <button class="chip ${!location ? 'active' : ''}" data-loc="">All locations</button>
      ${locations.locations.map((l) => `<button class="chip ${String(l.id) === String(location) ? 'active' : ''}" data-loc="${l.id}">${esc(l.name)}</button>`).join('')}
    </div>
    ${data.books.length ? `<div class="grid">${data.books.map(bookCard).join('')}</div>` : `<div class="empty"><strong>No volumes found</strong>Try a different word, or a different shelf.</div>`}
    ${data.pages > 1 ? `
      <div class="pager">
        <button class="btn btn-outline" id="prev-page" ${page <= 1 ? 'disabled' : ''}>← Previous</button>
        <span class="pager-info">Page ${page} of ${data.pages}</span>
        <button class="btn btn-outline" id="next-page" ${page >= data.pages ? 'disabled' : ''}>Next →</button>
      </div>` : ''}`;
  $('#searchbar').addEventListener('submit', (e) => { e.preventDefault(); goCatalog({ q: $('#search-input').value, location, genre, sort, page: 1 }); });
  $('#genre-select').addEventListener('change', (e) => goCatalog({ q, location, genre: e.target.value, sort, page: 1 }));
  $('#sort-select').addEventListener('change', (e) => goCatalog({ q, location, genre, sort: e.target.value, page: 1 }));
  $('#location-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip'); if (!chip) return;
    goCatalog({ q, location: chip.dataset.loc, genre, sort, page: 1 });
  });
  $('#prev-page')?.addEventListener('click', () => goCatalog({ q, location, genre, sort, page: page - 1 }));
  $('#next-page')?.addEventListener('click', () => goCatalog({ q, location, genre, sort, page: page + 1 }));
  const input = $('#search-input');
  if (!q) input.focus();
  input.addEventListener('keyup', debounce(() => {
    if (input.value !== q) goCatalog({ q: input.value, location, genre, sort, page: 1 });
  }, 350));
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function goCatalog({ q, location, genre, sort, page }) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (location) params.set('location', location);
  if (genre) params.set('genre', genre);
  if (sort && sort !== 'title') params.set('sort', sort);
  if (page > 1) params.set('page', page);
  location.hash = `#/${params.toString() ? '?' + params : ''}`;
}

// ---------- book detail ----------
async function renderBook(id) {
  main.innerHTML = `<div class="loading">Opening…</div>`;
  const { book, reviews } = await api(`/api/books/${id}`);
  const myReserve = book.activeReservation;
  const mine = reviews.find((r) => r.mine);
  main.innerHTML = `
    <a class="btn-link" href="#/">← Back to the catalogue</a>
    <div class="detail" style="margin-top:1rem">
      <img class="detail-cover" src="${book.cover}" alt="Cover of ${esc(book.title)}">
      <div class="detail-info">
        <p class="kicker">${esc(book.genre)} · First published ${book.year}</p>
        <h1>${esc(book.title)}</h1>
        <p class="detail-author">by ${esc(book.author)}</p>
        <div class="detail-meta">
          <span>${book.pages} pages</span><span>ISBN ${esc(book.isbn)}</span><span>${esc(book.location)}</span>
          <span>${starsInline(book.rating)} · ${book.reviewCount} review${book.reviewCount === 1 ? '' : 's'}</span>
        </div>
        <p class="detail-desc">${esc(book.description)}</p>
        <div class="detail-actions" id="reserve-area"></div>
        <p class="detail-note" id="reserve-note"></p>
        <div class="review-list">
          <h2>Reviews ${reviews.length ? `<span style="color:var(--ink-faint);font-weight:400;font-size:.9rem">(${reviews.length} recent)</span>` : ''}</h2>
          ${reviews.map((r) => `
            <div class="review">
              <div class="review-head"><span class="review-name">${esc(r.member)}${r.mine ? ' · you' : ''}</span><span>${starsInline(r.rating)}</span></div>
              <p class="review-body">${esc(r.body)}</p>
            </div>`).join('') || '<p class="lead" style="font-style:italic">No reviews yet — be the first.</p>'}
        </div>
        <div class="review-form" id="review-form-area"></div>
      </div>
    </div>`;
  renderReserveArea(book, myReserve);
  renderReviewForm(book, mine);
}

function renderReserveArea(book, mine) {
  const area = $('#reserve-area');
  const note = $('#reserve-note');
  if (!state.member) {
    area.innerHTML = `<button class="btn btn-primary" id="reserve-btn">Reserve this volume</button>`;
    $('#reserve-btn').addEventListener('click', () => openAuth('login'));
    note.textContent = 'Membership is required to hold or queue a volume.';
    return;
  }
  if (mine) {
    area.innerHTML = `<button class="btn btn-outline" id="return-btn">Return now</button><span class="detail-note">Due ${esc(mine.dueDate)}</span>`;
    $('#return-btn').addEventListener('click', async () => {
      await api(`/api/reservations/${mine.id}/return`, { method: 'POST' });
      toast('Volume returned');
      renderBook(book.id);
    });
    note.textContent = 'You currently hold this volume.';
    return;
  }
  if (book.myQueuePosition) {
    area.innerHTML = `<span class="q-badge">Queue position ${book.myQueuePosition}</span><button class="btn btn-outline" id="cancel-btn">Leave queue</button>`;
    $('#cancel-btn').addEventListener('click', async () => {
      try {
        await api(`/api/reservations/${book.queuedId}/return`, { method: 'POST' });
        toast('Left the queue');
        renderBook(book.id);
      } catch (err) { toast(err.message); }
    });
    note.textContent = 'You are next in line; you will be reserved when a copy returns.';
    return;
  }
  const available = book.available;
  if (available > 0) {
    area.innerHTML = `<button class="btn btn-primary" id="reserve-btn">Reserve a copy</button><span class="detail-note">${available} of ${book.copies} ${book.copies === 1 ? 'copy' : 'copies'} available</span>`;
    $('#reserve-btn').addEventListener('click', async () => {
      try {
        const data = await api(`/api/books/${book.id}/reserve`, { method: 'POST' });
        toast(data.status === 'reserved' ? 'Reserved — due in 14 days' : `Queued — position ${data.queuePosition}`);
        renderBook(book.id);
      } catch (err) { toast(err.message); }
    });
    note.textContent = 'Hold period: 14 days. Renew once per loan.';
  } else {
    area.innerHTML = `<button class="btn btn-primary" id="reserve-btn">Join the queue</button><span class="detail-note">All copies are in use</span>`;
    $('#reserve-btn').addEventListener('click', async () => {
      try {
        const data = await api(`/api/books/${book.id}/reserve`, { method: 'POST' });
        toast(`Queued — position ${data.queuePosition}`);
        renderBook(book.id);
      } catch (err) { toast(err.message); }
    });
    note.textContent = 'You will be reserved the moment a copy returns.';
  }
}

function renderReviewForm(book, mine) {
  const area = $('#review-form-area');
  if (!state.member) {
    area.innerHTML = `<button class="btn btn-outline" id="review-login">Sign in to write a review</button>`;
    $('#review-login').addEventListener('click', () => openAuth('login'));
    return;
  }
  let rating = mine ? mine.rating : 0;
  area.innerHTML = `
    <h3>${mine ? 'Your review' : 'Write a review'}</h3>
    <div class="star-picker" id="star-picker">
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" class="${n <= rating ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}
    </div>
    <textarea id="review-body" placeholder="What did you find in it?">${esc(mine ? mine.body : '')}</textarea>
    <div style="display:flex;gap:.6rem;margin-top:.6rem;align-items:center">
      <button class="btn btn-primary" id="review-submit">${mine ? 'Update review' : 'Post review'}</button>
    </div>`;
  $('#star-picker').addEventListener('click', (e) => {
    const btn = e.target.closest('button'); if (!btn) return;
    rating = Number(btn.dataset.n);
    $$('#star-picker button').forEach((b) => b.classList.toggle('on', Number(b.dataset.n) <= rating));
  });
  $('#review-submit').addEventListener('click', async () => {
    const body = $('#review-body').value.trim();
    if (!rating) return toast('Choose a star rating');
    if (body.length < 3) return toast('A short note is required');
    try {
      await api(`/api/books/${book.id}/reviews`, { method: 'POST', body: { rating, body } });
      toast(mine ? 'Review updated' : 'Review posted');
      renderBook(book.id);
    } catch (err) { toast(err.message); }
  });
}

// ---------- shelf ----------
async function renderShelf() {
  main.innerHTML = `<div class="loading">Loading your shelf…</div>`;
  if (!state.member) {
    main.innerHTML = `<div class="empty"><strong>Your shelf is private</strong>Sign in to see your loans, queue and returns.<br><button class="btn btn-primary" style="margin-top:1rem" id="shelf-login">Sign in</button></div>`;
    $('#shelf-login').addEventListener('click', () => openAuth('login'));
    return;
  }
  const { reservations } = await api('/api/reservations');
  const active = reservations.filter((r) => r.status === 'reserved');
  const queued = reservations.filter((r) => r.status === 'queued');
  const returned = reservations.filter((r) => r.status === 'returned').slice(0, 10);
  const itemHtml = (r, idx) => {
    const sub = r.status === 'reserved'
      ? `Due ${esc(r.dueDate || '—')} · ${esc(r.author)}`
      : r.status === 'queued'
        ? `Queue position ${reservations.filter((x) => x.status === 'queued' && x.created_at <= r.created_at).length} · ${esc(r.author)}`
        : `Returned ${esc((r.returnedAt || '').slice(0, 10))} · ${esc(r.author)}`;
    const actions = r.status === 'reserved'
      ? `<button class="btn btn-outline" data-renew="${r.id}">Renew</button><button class="btn btn-danger" data-return="${r.id}">Return</button>`
      : r.status === 'queued'
        ? `<button class="btn btn-outline" data-return="${r.id}">Leave queue</button>`
        : '';
    return `<div class="shelf-item">
      <img class="cover" data-cover-for="${r.book_id}" alt="">
      <div><div class="shelf-title">${esc(r.title)}</div><div class="shelf-sub">${sub}</div></div>
      <div class="shelf-actions">${actions}</div>
    </div>`;
  };
  main.innerHTML = `
    <div class="page-head"><p class="kicker">My Shelf</p><h1>Held & queued</h1></div>
    <div class="shelf-group">
      <h2>On loan (${active.length})</h2>
      ${active.length ? active.map(itemHtml).join('') : '<p class="lead">Nothing on loan right now.</p>'}
    </div>
    <div class="shelf-group">
      <h2>Queued (${queued.length})</h2>
      ${queued.length ? queued.map(itemHtml).join('') : '<p class="lead">Nothing in the queue.</p>'}
    </div>
    <div class="shelf-group">
      <h2>Recently returned</h2>
      ${returned.length ? returned.map(itemHtml).join('') : '<p class="lead">Returns will appear here.</p>'}
    </div>`;
  $$('[data-return]', main).forEach((btn) => btn.addEventListener('click', async () => {
    await api(`/api/reservations/${btn.dataset.return}/return`, { method: 'POST' });
    toast('Returned');
    renderShelf();
  }));
  $$('[data-renew]', main).forEach((btn) => btn.addEventListener('click', async () => {
    const data = await api(`/api/reservations/${btn.dataset.renew}/renew`, { method: 'POST' });
    toast(`Renewed — due ${data.dueDate}`);
    renderShelf();
  }));
  hydrateCovers(main);
}
async function hydrateCovers(root) {
  let i = 0;
  for (const img of $$('[data-cover-for]', root)) {
    i++;
    api(`/api/books/${img.dataset.coverFor}`).then(({ book }) => { img.src = book.cover; }).catch(() => {});
  }
}

// ---------- locations ----------
async function renderLocations() {
  main.innerHTML = `<div class="loading">Loading locations…</div>`;
  const { locations } = await api('/api/locations');
  main.innerHTML = `
    <div class="page-head"><p class="kicker">The Collection</p><h1>Locations</h1><p class="lead">Four rooms, one shelf. Every volume lives somewhere on purpose.</p></div>
    <div class="loc-grid">
      ${locations.map((l) => `
        <a class="loc-card" href="#/?location=${l.id}" style="text-decoration:none">
          <p class="loc-city">${esc(l.city)}</p>
          <h2>${esc(l.name)}</h2>
          <p class="loc-notes">${esc(l.notes)}</p>
          <div class="loc-count">${Number(l.bookCount).toLocaleString()} volumes</div>
        </a>`).join('')}
    </div>`;
}

// ---------- auth header ----------
function renderAuthArea() {
  if (state.member) {
    authArea.innerHTML = `<div class="member-chip"><span class="member-avatar">${esc(initials(state.member.name))}</span><span class="member-name">${esc(state.member.name)}</span></div><button class="btn-link" id="logout-btn">Sign out</button>`;
    $('#logout-btn').addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST' });
      state.member = null;
      renderAuthArea();
      render();
      toast('Signed out');
    });
  } else {
    authArea.innerHTML = `<button class="btn-link" id="login-btn">Sign in</button><button class="btn btn-primary" id="register-btn">Join the list</button>`;
    $('#login-btn').addEventListener('click', () => openAuth('login'));
    $('#register-btn').addEventListener('click', () => openAuth('register'));
  }
}

// ---------- boot ----------
async function boot() {
  try {
    const { member } = await api('/api/me');
    state.member = member;
  } catch { state.member = null; }
  renderAuthArea();
  render();
}
boot();
