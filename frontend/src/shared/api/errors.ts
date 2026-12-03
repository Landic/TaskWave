/** Error body of the API: {"error": {"code", "message", "details"}}. */
export interface ApiErrorPayload {
  code: string;
  message: string;
  details: unknown;
}

interface ValidationDetail {
  loc: (string | number)[];
  msg: string;
  type: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code;
    this.details = payload.details;
  }

  /** Field → message map for 422 validation errors (by the last element of `loc`). */
  fieldErrors(): Record<string, string> {
    if (this.code !== 'validation_error' || !Array.isArray(this.details)) return {};
    const result: Record<string, string> = {};
    for (const detail of this.details as ValidationDetail[]) {
      const field = detail.loc.at(-1);
      if (typeof field === 'string' && !(field in result)) {
        // Pydantic prefixes custom validator messages with "Value error, "
        result[field] = detail.msg.replace(/^Value error, /, '');
      }
    }
    return result;
  }

  /** Numeric value from `details` (e.g. attempts_left, retry_after). */
  detailNumber(key: string): number | undefined {
    if (this.details && typeof this.details === 'object' && key in this.details) {
      const value = (this.details as Record<string, unknown>)[key];
      return typeof value === 'number' ? value : undefined;
    }
    return undefined;
  }
}

export const NETWORK_ERROR_CODE = 'network_error';

export function networkError(): ApiError {
  return new ApiError(0, {
    code: NETWORK_ERROR_CODE,
    message: 'Could not reach the server. Check your connection and try again.',
    details: null,
  });
}

/** Builds an ApiError from a failed response (tolerates non-JSON bodies from proxies). */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: ApiErrorPayload };
    if (body.error?.code) return new ApiError(response.status, body.error);
  } catch {
    // fall through to the generic error
  }
  return new ApiError(response.status, {
    code: 'http_error',
    message: response.statusText || `Request failed with status ${response.status}`,
    details: null,
  });
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}
