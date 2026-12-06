// The client's only door to the server: the REST contract, one function per
// operation. Errors arrive as RFC 9457 problem documents and surface as
// ApiError, so views can show the server's own words.

export class ApiError extends Error {
  constructor(status, problem) {
    super(problem?.title ?? 'Request failed');
    this.status = status;
    this.detail = problem?.detail ?? 'The library could not complete that request.';
    this.type = problem?.type ?? '/problems/internal';
  }
}

// A PATCH is a merge patch, which is the media type the contract declares for
// an update; every other body is JSON.
async function request(path, { method = 'GET', body, query } = {}) {
  const url = new URL(path, location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined
      ? {}
      : { 'content-type': method === 'PATCH' ? 'application/merge-patch+json' : 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined;
  const type = response.headers.get('content-type') ?? '';
  const payload = type.includes('json') ? await response.json() : undefined;
  if (!response.ok) throw new ApiError(response.status, payload);
  return payload;
}

const q = (params) => ({ query: params });

export const api = {
  // catalog
  locations: () => request('/locations'),
  location: (id) => request(`/locations/${encodeURIComponent(id)}`),
  listBooks: (params) => request('/books', q(params)),
  book: (id) => request(`/books/${encodeURIComponent(id)}`),
  search: (params) => request('/books/search', q(params)),

  // account
  me: () => request('/members/me'),
  join: (body) => request('/members/join', { method: 'POST', body }),
  signIn: (body) => request('/members/sign-in', { method: 'POST', body }),
  signOut: () => request('/members/sign-out', { method: 'POST' }),

  // reservations
  reserve: (bookId) => request('/reservations', { method: 'POST', body: { book_id: bookId } }),
  myReservations: (params) => request('/reservations/mine', q(params)),
  collect: (id) => request(`/reservations/${encodeURIComponent(id)}/collect`, { method: 'POST' }),
  renew: (id) => request(`/reservations/${encodeURIComponent(id)}/renew`, { method: 'POST' }),
  returnLoan: (id) => request(`/reservations/${encodeURIComponent(id)}/return`, { method: 'POST' }),
  cancel: (id) => request(`/reservations/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),

  // reviews
  reviews: (params) => request('/reviews', q(params)),
  createReview: (body) => request('/reviews', { method: 'POST', body }),
  updateReview: (id, body) => request(`/reviews/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteReview: (id) => request(`/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
