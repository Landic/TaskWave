import { describe, expect, it } from 'vitest';

import { createQueryClient } from '@/app/queryClient';
import { ApiError } from '@/shared/api/errors';
import { useToastStore } from '@/shared/ui/toast';

function apiError(status: number, message = 'Nope') {
  return new ApiError(status, { code: 'x', message, details: null });
}

describe('query client', () => {
  it('retries network and server errors, not client errors', () => {
    const retry = createQueryClient().getDefaultOptions().queries?.retry;
    if (typeof retry !== 'function') throw new Error('retry must be a function');
    expect(retry(0, apiError(404))).toBe(false);
    expect(retry(0, apiError(500))).toBe(true);
    expect(retry(0, new Error('offline'))).toBe(true);
    expect(retry(2, apiError(503))).toBe(false);
  });

  it('reports failed mutations without their own handler', async () => {
    const client = createQueryClient();
    const run = (onError?: () => void) =>
      client
        .getMutationCache()
        .build(client, {
          mutationFn: () => Promise.reject(apiError(409, 'Board is archived')),
          onError,
        })
        .execute(undefined)
        .catch(() => undefined);

    await run();
    await run(() => undefined);
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(new Error('x')) })
      .execute(undefined)
      .catch(() => undefined);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      'Board is archived',
      'Something went wrong.',
    ]);
  });
});
