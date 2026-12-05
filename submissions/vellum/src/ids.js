// Identifiers are stable, typed, and use the same shape the contract declares:
// bk_000123, rs_000042, rv_000123, mb_00001, lc_ashgrove. They are built here
// rather than in SQL so the format lives in one place.
const pad = (n, width) => String(n).padStart(width, '0');

export const bookId = (n) => `bk_${pad(n, 6)}`;
export const reservationId = (n) => `rs_${pad(n, 6)}`;
export const reviewId = (n) => `rv_${pad(n, 6)}`;
export const memberId = (n) => `mb_${pad(n, 5)}`;

// Branch ids are words, because they appear in URLs and are read aloud.
export const LOCATION_IDS = [
  'lc_ashgrove',
  'lc_harbour',
  'lc_meridian',
  'lc_quarry',
  'lc_willow',
];
