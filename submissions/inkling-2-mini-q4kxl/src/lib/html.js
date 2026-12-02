// Minimal HTML helpers: escaping, stars, rating badge. No client JS anywhere.

export function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stars(rating) {
  const full = Math.floor(rating + 0.0001);
  const half = rating - full >= 0.5 ? 1 : 0;
  let out = `<span class="stars" role="img" aria-label="${rating.toFixed(1)} out of 5 stars">`;
  for (let i = 1; i <= 5; i++) {
    if (i <= full) out += '<span class="star filled" aria-hidden="true">★</span>';
    else if (i === full + 1 && half) out += '<span class="star half" aria-hidden="true">★</span>';
    else out += '<span class="star" aria-hidden="true">★</span>';
  }
  out += '</span>';
  return out;
}

export function ratingBadge(rating, count) {
  if (!count) return '<span class="muted small">No reviews yet</span>';
  return `<span class="rating-badge">${stars(rating)}<span class="rating-num">${rating.toFixed(1)}</span><span class="muted small">· ${count} review${count === 1 ? '' : 's'}</span></span>`;
}

export function yearAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((now - d) / 86400000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

export function formatDate(iso, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', opts);
}

export function formatDateTime(iso, opts = { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', opts);
}

export function formatDistance(days) {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} ago`;
  if (days < 7) return `in ${days} days`;
  if (days < 30) return `in ${Math.floor(days / 7)} week${Math.floor(days / 7) === 1 ? '' : 's'}`;
  return `in ${Math.floor(days / 30)} month${Math.floor(days / 30) === 1 ? '' : 's'}`;
}
