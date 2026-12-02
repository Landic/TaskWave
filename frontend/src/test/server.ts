import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

/** Default handlers; tests override them via server.use(). */
export const handlers = [
  http.get('*/health', () => HttpResponse.json({ status: 'ok', database: 'ok', redis: 'ok' })),
];

export const server = setupServer(...handlers);
