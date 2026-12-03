import { MutationCache, QueryClient } from '@tanstack/react-query';

import { ApiError } from '@/shared/api/errors';
import { toast } from '@/shared/ui/toast';

const MAX_RETRIES = 2;

/** Client errors (4xx) won't change on retry; network and 5xx errors might. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    mutationCache: new MutationCache({
      // Mutations without their own onError report failures with a toast
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.onError) return;
        toast.error(error instanceof ApiError ? error.message : 'Something went wrong.');
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetry,
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
