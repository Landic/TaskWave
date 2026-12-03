import { http, HttpResponse } from 'msw';

import type { TokenResponse, User } from '@/shared/api/types';

export const testUser: User = {
  id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a01',
  email: 'anna@example.com',
  name: 'Anna Kovaleva',
  avatar_url: null,
  created_at: '2026-12-01T10:00:00Z',
};

export function tokenResponse(accessToken = 'access-1', user: User = testUser): TokenResponse {
  return { access_token: accessToken, token_type: 'bearer', expires_in: 900, user };
}

export function apiError(status: number, code: string, message: string, details: unknown = null) {
  return HttpResponse.json({ error: { code, message, details } }, { status });
}

/** Refresh succeeds: the app starts with a restored session. */
export const signedInRefresh = http.post('*/api/v1/auth/refresh', () =>
  HttpResponse.json(tokenResponse()),
);
