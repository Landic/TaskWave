import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

import { apiError } from '@/test/fixtures';

/** Default handlers (a signed-out visitor); tests override them via server.use(). */
export const handlers = [
  http.get('*/health', () => HttpResponse.json({ status: 'ok', database: 'ok', redis: 'ok' })),
  http.post('*/api/v1/auth/refresh', () =>
    apiError(401, 'invalid_refresh_token', 'Invalid or expired session'),
  ),
  http.post('*/api/v1/auth/logout', () => new HttpResponse(null, { status: 204 })),
];

export const server = setupServer(...handlers);
