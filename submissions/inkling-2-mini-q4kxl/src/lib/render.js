// Page shell: header, footer, flash notice, no client JS.
import { esc } from './html.js';

export function csrfInput(csrf) {
  return `<input type="hidden" name="_csrf" value="${esc(csrf)}">`;
}

export function layout({ title, description, user, current, flash, body, wide = false, csrf = '' }) {
  const year = new Date().getFullYear();
  const nav = [
    { href: '/', label: 'Home', key: 'home' },
    { href: '/search', label: 'Browse', key: 'search' },
    { href: '/subjects', label: 'Subjects', key: 'subjects' },
    { href: '/locations', label: 'Locations', key: 'locations' },
  ];
  const navHtml = nav
    .map((n) => {
      const active = current === n.key ? ' class="active" aria-current="page"' : '';
      return `<a href="${esc(n.href)}"${active}>${esc(n.label)}</a>`;
    })
    .join('');

  const authHtml = user
    ? `<span class="signed-in"><span class="signed-in-name">${esc(user.display_name)}</span><a href="/account" aria-current="${current === 'account' ? 'page' : 'false'}">Your account</a><form method="post" action="/logout" class="inline-form" data-no-confirm>${csrfInput(csrf)}<button type="submit" class="link-btn">Sign out</button></form></span>`
    : `<a href="/login">Sign in</a><a class="btn btn-sm" href="/register">Register</a>`;

  const flashHtml = flash
    ? `<div class="flash" role="status">${esc(flash)}</div>`
    : '';

  const fullTitle = title ? `${title} · The Athenaeum` : 'The Athenaeum';
  const desc = description || 'A private collection of rare books — browse the catalog, reserve and return volumes, and keep your place in the archive.';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#22352b">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to main content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="The Athenaeum home">
      <svg class="brand-mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
        <rect x="4" y="4" width="24" height="24" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <path d="M11 9v14M21 9v14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M7 23h18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
      <span class="brand-text">
        <span class="brand-word">The Athenaeum</span>
        <span class="brand-sub">A private collection of rare books</span>
      </span>
    </a>
    <nav class="site-nav" aria-label="Primary">${navHtml}</nav>
    <div class="site-auth">${authHtml}</div>
  </div>
</header>
<div class="wrap">
  ${flashHtml}
</div>
<main id="main" class="${wide ? 'wrap wide' : 'wrap'}">${body}</main>
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div class="footer-brand">
      <p class="footer-word">The Athenaeum</p>
      <p class="footer-blurb">A quiet archive of the printed word — rare first editions, hand-annotated herbals, weathered charts and the books that shaped how we see the world.</p>
    </div>
    <nav class="footer-col" aria-label="Collection">
      <p class="footer-head">Collection</p>
      <a href="/search">Browse the catalog</a>
      <a href="/subjects">Subjects</a>
      <a href="/locations">Locations</a>
    </nav>
    <nav class="footer-col" aria-label="Reading">
      <p class="footer-head">Reading</p>
      <a href="/account">Your account</a>
      <a href="/login">Sign in</a>
      <a href="/register">Register</a>
    </nav>
    <div class="footer-col">
      <p class="footer-head">Colophon</p>
      <p class="footer-meta">Five locations · 5,000 volumes</p>
      <p class="footer-meta">Served by SQLite</p>
      <p class="footer-meta">© ${year} The Athenaeum</p>
    </div>
  </div>
</footer>
</body>
</html>`;
}

