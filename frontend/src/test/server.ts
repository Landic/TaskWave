import { http, HttpResponse, ws } from 'msw';
import { setupServer } from 'msw/node';

import { apiError } from '@/test/fixtures';

/** Every realtime socket of the app (`/ws/boards/{id}`, `/ws/me`); tests add their own handlers. */
export const realtime = ws.link(/\/ws\/(boards\/[^/]+|me)$/);

/** Default socket: answers the auth message with `ready` and stays quiet. */
const quietSocket = realtime.addEventListener('connection', ({ client }) => {
  client.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { type: string };
    if (message.type !== 'auth') return;
    const isUser = client.url.pathname === '/ws/me';
    client.send(
      JSON.stringify({ type: 'ready', data: isUser ? { unread_count: 0 } : { users: [] } }),
    );
  });
});

/** Default handlers (a signed-out visitor); tests override them via server.use(). */
export const handlers = [
  http.get('*/health', () => HttpResponse.json({ status: 'ok', database: 'ok', redis: 'ok' })),
  http.post('*/api/v1/auth/refresh', () =>
    apiError(401, 'invalid_refresh_token', 'Invalid or expired session'),
  ),
  http.post('*/api/v1/auth/logout', () => new HttpResponse(null, { status: 204 })),
  http.get('*/api/v1/notifications', () =>
    HttpResponse.json({ items: [], next_cursor: null, unread_count: 0 }),
  ),
  quietSocket,
];

export const server = setupServer(...handlers);
