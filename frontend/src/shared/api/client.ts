import { errorFromResponse, networkError } from '@/shared/api/errors';

export const API_PREFIX = '/api/v1';

/**
 * Hooks through which the auth feature plugs into the client
 * (keeps shared/api independent of the session store).
 */
export interface AuthHooks {
  getAccessToken: () => string | null;
  /** Gets a new access token via the refresh cookie; null when the session is gone */
  refresh: () => Promise<string | null>;
  /** Called when a request fails with 401 and the session cannot be refreshed */
  onSessionExpired: () => void;
}

let authHooks: AuthHooks = {
  getAccessToken: () => null,
  refresh: () => Promise.resolve(null),
  onSessionExpired: () => undefined,
};

export function configureAuth(hooks: AuthHooks): void {
  authHooks = hooks;
}

let refreshInFlight: Promise<string | null> | null = null;

/**
 * Single-flight refresh: concurrent 401s (and React StrictMode double effects) share one
 * /auth/refresh call, so the refresh token is rotated only once.
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= authHooks.refresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** false for public endpoints (login, register): no token, no refresh on 401 */
  auth?: boolean;
}

// Ids of this tab's recent changes: realtime echoes of them are already in the cache
const MAX_OWN_MUTATIONS = 500;
const ownMutations = new Set<string>();

function newMutationId(): string {
  const id =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  ownMutations.add(id);
  if (ownMutations.size > MAX_OWN_MUTATIONS) {
    const oldest = ownMutations.values().next().value;
    if (oldest !== undefined) ownMutations.delete(oldest);
  }
  return id;
}

/** True when a realtime event was caused by a request of this tab. */
export function isOwnMutation(id: string | null | undefined): boolean {
  return id != null && ownMutations.has(id);
}

function buildUrl(path: string, query: RequestOptions['query']): string {
  const url = `${API_PREFIX}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

/**
 * JSON request to the API. Throws ApiError on failure. On 401 it refreshes the access
 * token once and repeats the request; if that fails the session is considered expired.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal, auth = true } = options;
  const url = buildUrl(path, query);
  // The same id is sent on retry so the server (and realtime echo filtering) sees one mutation
  const mutationId = method === 'GET' ? null : newMutationId();

  const send = async (token: string | null): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (mutationId) headers['X-Client-Mutation-Id'] = mutationId;
    try {
      return await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw networkError();
    }
  };

  let response = await send(auth ? authHooks.getAccessToken() : null);

  if (response.status === 401 && auth) {
    const token = await refreshAccessToken();
    if (!token) {
      authHooks.onSessionExpired();
      throw await errorFromResponse(response);
    }
    response = await send(token);
    if (response.status === 401) authHooks.onSessionExpired();
  }

  if (!response.ok) throw await errorFromResponse(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface UploadOptions {
  /** Multipart field name */
  field?: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

function sendUpload(
  url: string,
  file: File,
  token: string | null,
  { field = 'file', onProgress, signal }: UploadOptions,
): Promise<Response> {
  // fetch() cannot report upload progress; XMLHttpRequest can
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('X-Client-Mutation-Id', newMutationId());
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () =>
      resolve(
        new Response(xhr.status === 204 ? null : xhr.responseText, {
          status: xhr.status,
          headers: { 'Content-Type': xhr.getResponseHeader('Content-Type') ?? 'application/json' },
        }),
      );
    xhr.onerror = () => reject(networkError());
    xhr.onabort = () => reject(new DOMException('Upload aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    const form = new FormData();
    form.append(field, file);
    xhr.send(form);
  });
}

/** Multipart upload with progress; same error and 401 handling as apiRequest. */
export async function uploadFile<T>(
  path: string,
  file: File,
  options: UploadOptions = {},
): Promise<T> {
  const url = buildUrl(path, undefined);
  let response = await sendUpload(url, file, authHooks.getAccessToken(), options);
  if (response.status === 401) {
    const token = await refreshAccessToken();
    if (!token) {
      authHooks.onSessionExpired();
      throw await errorFromResponse(response);
    }
    response = await sendUpload(url, file, token, options);
    if (response.status === 401) authHooks.onSessionExpired();
  }
  if (!response.ok) throw await errorFromResponse(response);
  return (await response.json()) as T;
}
