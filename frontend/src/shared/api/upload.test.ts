import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configureAuth, isOwnMutation, uploadFile } from '@/shared/api/client';
import { ApiError } from '@/shared/api/errors';
import { apiError } from '@/test/fixtures';
import { server } from '@/test/server';

let accessToken: string | null;
const refresh = vi.fn<() => Promise<string | null>>();
const onSessionExpired = vi.fn();

beforeEach(() => {
  accessToken = 'old-token';
  refresh.mockReset();
  onSessionExpired.mockReset();
  configureAuth({ getAccessToken: () => accessToken, refresh, onSessionExpired });
});

const file = () => new File(['hello'], 'notes.txt', { type: 'text/plain' });

describe('uploadFile', () => {
  it('sends multipart data with the token and a mutation id', async () => {
    const seen: { auth: string | null; mutation: string | null; name: string }[] = [];
    server.use(
      http.post('*/api/v1/cards/c1/attachments', async ({ request }) => {
        const body = await request.text();
        seen.push({
          auth: request.headers.get('authorization'),
          mutation: request.headers.get('x-client-mutation-id'),
          name: /filename="notes.txt"/.test(body) ? 'notes.txt' : body.slice(0, 80),
        });
        return HttpResponse.json({ id: 'a1' }, { status: 201 });
      }),
    );
    await expect(uploadFile('/cards/c1/attachments', file())).resolves.toEqual({ id: 'a1' });
    expect(seen).toEqual([
      { auth: 'Bearer old-token', mutation: expect.any(String), name: 'notes.txt' },
    ]);
    // Realtime echoes of this upload are recognised as this tab's own
    expect(isOwnMutation(seen[0]?.mutation)).toBe(true);
    expect(isOwnMutation('someone-else')).toBe(false);
  });

  it('refreshes an expired token once and retries', async () => {
    refresh.mockResolvedValue('new-token');
    server.use(
      http.post('*/api/v1/upload', ({ request }) =>
        request.headers.get('authorization') === 'Bearer new-token'
          ? HttpResponse.json({ ok: true }, { status: 201 })
          : apiError(401, 'invalid_token', 'Expired'),
      ),
    );
    await expect(uploadFile('/upload', file())).resolves.toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('ends the session when the token cannot be refreshed', async () => {
    refresh.mockResolvedValue(null);
    server.use(http.post('*/api/v1/upload', () => apiError(401, 'invalid_token', 'Expired')));
    await expect(uploadFile('/upload', file())).rejects.toBeInstanceOf(ApiError);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('reports server errors', async () => {
    server.use(http.post('*/api/v1/upload', () => apiError(413, 'file_too_large', 'Too large')));
    await expect(uploadFile('/upload', file())).rejects.toMatchObject({
      status: 413,
      code: 'file_too_large',
    });
  });
});
