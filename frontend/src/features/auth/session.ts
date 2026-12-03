import { useEffect } from 'react';

import { useSessionStore } from '@/features/auth/sessionStore';
import { API_PREFIX, apiRequest, configureAuth, refreshAccessToken } from '@/shared/api/client';
import { errorFromResponse, networkError } from '@/shared/api/errors';
import type { LoginRequest, RegisterRequest, TokenResponse } from '@/shared/api/types';

const CONFLICT_RETRY_DELAY_MS = 400;
const AUTH_CHANNEL = 'tw-auth';

const channel: BroadcastChannel | null =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel(AUTH_CHANNEL) : null;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Exchanges the refresh cookie for a new access token. Returns null when there is no session. */
async function refreshViaCookie(): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(`${API_PREFIX}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });
    } catch {
      throw networkError();
    }

    if (response.ok) {
      const data = (await response.json()) as TokenResponse;
      useSessionStore.getState().setSession(data.access_token, data.user);
      return data.access_token;
    }
    if (response.status !== 401) throw await errorFromResponse(response);

    const error = await errorFromResponse(response);
    // Another tab rotated the token a moment ago; the cookie jar already holds the new one
    if (error.code === 'refresh_conflict' && attempt === 0) {
      await delay(CONFLICT_RETRY_DELAY_MS);
      continue;
    }
    break;
  }
  useSessionStore.getState().clear();
  return null;
}

configureAuth({
  getAccessToken: () => useSessionStore.getState().accessToken,
  refresh: refreshViaCookie,
  onSessionExpired: () => useSessionStore.getState().clear(),
});

// Signing out in one tab signs out the others
channel?.addEventListener('message', (event: MessageEvent<string>) => {
  if (event.data === 'logout') useSessionStore.getState().clear();
});

function applyTokens(data: TokenResponse): TokenResponse {
  useSessionStore.getState().setSession(data.access_token, data.user);
  return data;
}

export async function login(body: LoginRequest): Promise<TokenResponse> {
  return applyTokens(
    await apiRequest<TokenResponse>('/auth/login', { method: 'POST', body, auth: false }),
  );
}

export async function register(body: RegisterRequest): Promise<TokenResponse> {
  return applyTokens(
    await apiRequest<TokenResponse>('/auth/register', { method: 'POST', body, auth: false }),
  );
}

export async function logout(): Promise<void> {
  try {
    await apiRequest<undefined>('/auth/logout', { method: 'POST', auth: false });
  } finally {
    // Even if the server is unreachable the local session ends
    useSessionStore.getState().clear();
    channel?.postMessage('logout');
  }
}

/** Restores the session from the refresh cookie (once per app load). */
export async function restoreSession(): Promise<void> {
  try {
    await refreshAccessToken();
  } catch {
    // Server unreachable: treat as signed out, the sign-in form will report errors
    useSessionStore.getState().clear();
  }
}

export function useSessionBootstrap(): void {
  const status = useSessionStore((state) => state.status);
  useEffect(() => {
    if (status === 'unknown') void restoreSession();
  }, [status]);
}
