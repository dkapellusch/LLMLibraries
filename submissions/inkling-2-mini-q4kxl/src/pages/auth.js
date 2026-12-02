// Auth pages: sign in, register.
import { esc } from '../lib/html.js';
import { csrfInput } from '../lib/render.js';

export function loginPage(ctx) {
  const { errors = {}, next = '', csrf } = ctx;
  const err = (k) => errors[k] ? `<p class="form-error" role="alert">${esc(errors[k])}</p>` : '';
  const errBlock = Object.values(errors).some(Boolean)
    ? `<div class="form-errors">${Object.values(errors).filter(Boolean).map((m) => `<p class="form-error" role="alert">${esc(m)}</p>`).join('')}</div>`
    : '';
  return `
<div class="auth-shell">
  <div class="auth-card">
    <p class="eyebrow">Private collection</p>
    <h1 class="auth-title">Sign in</h1>
    <p class="auth-lede">Welcome back to the collection. Your account is kept private.</p>
    ${errBlock}
    <form method="post" action="/login" class="stack-form">
      ${csrfInput(csrf)}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      <label class="field" for="email">
        <span class="field-label">Email</span>
        <input id="email" name="email" type="email" required autofocus autocomplete="email" spellcheck="false">
      </label>
      <label class="field" for="password">
        <span class="field-label">Password</span>
        <input id="password" name="password" type="password" required autocomplete="current-password">
      </label>
      <button type="submit" class="btn btn-primary btn-block">Sign in</button>
    </form>
    <p class="auth-switch">New to the collection? <a href="/register${next ? `?next=${encodeURIComponent(next)}` : ''}">Register</a></p>
  </div>
</div>
`;
}

export function registerPage(ctx) {
  const { errors = {}, next = '', csrf } = ctx;
  const errBlock = Object.values(errors).some(Boolean)
    ? `<div class="form-errors">${Object.values(errors).filter(Boolean).map((m) => `<p class="form-error" role="alert">${esc(m)}</p>`).join('')}</div>`
    : '';
  return `
<div class="auth-shell">
  <div class="auth-card">
    <p class="eyebrow">Private collection</p>
    <h1 class="auth-title">Register</h1>
    <p class="auth-lede">Join the collection. Registration takes a minute.</p>
    ${errBlock}
    <form method="post" action="/register" class="stack-form">
      ${csrfInput(csrf)}
      ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}
      <label class="field" for="display_name">
        <span class="field-label">Display name</span>
        <input id="display_name" name="display_name" type="text" required minlength="2" maxlength="60" autocomplete="name">
      </label>
      <label class="field" for="username">
        <span class="field-label">Username</span>
        <input id="username" name="username" type="text" required minlength="3" maxlength="30" autocomplete="username" pattern="[a-zA-Z0-9._-]+" title="Letters, numbers, dot, underscore and hyphen">
      </label>
      <label class="field" for="email">
        <span class="field-label">Email</span>
        <input id="email" name="email" type="email" required autocomplete="email" spellcheck="false">
      </label>
      <label class="field" for="password">
        <span class="field-label">Password</span>
        <input id="password" name="password" type="password" required minlength="8" autocomplete="new-password">
        <span class="field-hint">At least 8 characters. Stored as a scrypt hash.</span>
      </label>
      <button type="submit" class="btn btn-primary btn-block">Create account</button>
    </form>
    <p class="auth-switch">Already a member? <a href="/login${next ? `?next=${encodeURIComponent(next)}` : ''}">Sign in</a></p>
  </div>
</div>
`;
}

export function notFoundPage(ctx) {
  return `
<div class="auth-shell">
  <div class="auth-card">
    <p class="eyebrow">Not found</p>
    <h1 class="auth-title">Page not found</h1>
    <p class="auth-lede">That page isn’t in the collection.</p>
    <a class="btn btn-primary" href="/">Back to the beginning</a>
  </div>
</div>
`;
}
