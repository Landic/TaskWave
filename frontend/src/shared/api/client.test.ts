import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest, configureAuth } from '@/shared/api/client';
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

/** /users/me accepts only "new-token", like an API whose access token has expired. */
function meRequiringNewToken(seenTokens: (string | null)[] = []) {
  return http.get('*/api/v1/users/me', ({ request }) => {
    const token = request.headers.get('authorization');
    seenTokens.push(token);
    return token === 'Bearer new-token'
      ? HttpResponse.json({ id: '1' })
      : apiError(401, 'invalid_token', 'Invalid or expired token');
  });
}

describe('apiRequest', () => {
  it('sends the bearer token, JSON body and a mutation id for writes', async () => {
    let headers: Headers | undefined;
    let body: unknown;
    server.use(
      http.patch('*/api/v1/users/me', async ({ request }) => {
        headers = request.headers;
        body = await request.json();
        return HttpResponse.json({ ok: true });
      }),
    );

    await apiRequest('/users/me', { method: 'PATCH', body: { name: 'Anna' } });

    expect(headers?.get('authorization')).toBe('Bearer old-token');
    expect(headers?.get('content-type')).toBe('application/json');
    expect(headers?.get('x-client-mutation-id')).toMatch(/.+/);
    expect(body).toEqual({ name: 'Anna' });
  });

  it('does not send a mutation id or token for public GET requests', async () => {
    let headers: Headers | undefined;
    server.use(
      http.get('*/api/v1/public', ({ request }) => {
        headers = request.headers;
        return HttpResponse.json({});
      }),
    );

    await apiRequest('/public', { auth: false, query: { q: 'a b', page: 2, skip: undefined } });

    expect(headers?.get('authorization')).toBeNull();
    expect(headers?.get('x-client-mutation-id')).toBeNull();
  });

  it('refreshes once for concurrent 401s and retries with the new token', async () => {
    const seen: (string | null)[] = [];
    server.use(meRequiringNewToken(seen));
    refresh.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      accessToken = 'new-token';
      return 'new-token';
    });

    const results = await Promise.all([apiRequest('/users/me'), apiRequest('/users/me')]);

    expect(results).toEqual([{ id: '1' }, { id: '1' }]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen.filter((token) => token === 'Bearer new-token')).toHaveLength(2);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('ends the session when the refresh fails', async () => {
    server.use(meRequiringNewToken());
    refresh.mockResolvedValue(null);

    const error = await apiRequest('/users/me').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('does not refresh for public endpoints', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        apiError(401, 'invalid_credentials', 'Invalid email or password', { attempts_left: 3 }),
      ),
    );

    const error = await apiRequest('/auth/login', { method: 'POST', body: {}, auth: false }).catch(
      (e: unknown) => e,
    );

    expect(refresh).not.toHaveBeenCalled();
    expect((error as ApiError).code).toBe('invalid_credentials');
    expect((error as ApiError).detailNumber('attempts_left')).toBe(3);
  });

  it('maps validation errors to fields', async () => {
    server.use(
      http.post('*/api/v1/auth/register', () =>
        apiError(422, 'validation_error', 'Validation error', [
          {
            loc: ['body', 'email'],
            msg: 'value is not a valid email address',
            type: 'value_error',
          },
          {
            loc: ['body', 'password'],
            msg: 'Value error, Password must be at least 8 characters long',
            type: 'value_error',
          },
        ]),
      ),
    );

    const error = (await apiRequest('/auth/register', {
      method: 'POST',
      body: {},
      auth: false,
    }).catch((e: unknown) => e)) as ApiError;

    expect(error.fieldErrors()).toEqual({
      email: 'value is not a valid email address',
      password: 'Password must be at least 8 characters long',
    });
  });

  it('turns a failed connection into a network_error', async () => {
    server.use(http.get('*/api/v1/users/me', () => HttpResponse.error()));

    const error = (await apiRequest('/users/me').catch((e: unknown) => e)) as ApiError;

    expect(error.code).toBe('network_error');
    expect(error.status).toBe(0);
  });

  it('tolerates non-JSON error bodies', async () => {
    server.use(
      http.get('*/api/v1/users/me', () => new HttpResponse('Bad gateway', { status: 502 })),
    );

    const error = (await apiRequest('/users/me').catch((e: unknown) => e)) as ApiError;

    expect(error.status).toBe(502);
    expect(error.code).toBe('http_error');
  });

  it('returns undefined for 204 responses', async () => {
    server.use(http.delete('*/api/v1/things/1', () => new HttpResponse(null, { status: 204 })));

    await expect(apiRequest('/things/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });
});
