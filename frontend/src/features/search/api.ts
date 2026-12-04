import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { apiRequest } from '@/shared/api/client';
import type { SearchPage } from '@/shared/api/types';

export const SEARCH_DEBOUNCE_MS = 250;
const PAGE_SIZE = 20;

export const searchKeys = {
  all: ['search'] as const,
  query: (q: string, boardId: string | null) => ['search', q, boardId] as const,
};

/** The value once it has stopped changing for `delay` ms. */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Cards matching the words in titles and descriptions (backend `GET /search`). */
export function useCardSearch(query: string, boardId: string | null) {
  const q = query.trim();
  return useInfiniteQuery({
    queryKey: searchKeys.query(q, boardId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest<SearchPage>('/search', {
        query: { q, board_id: boardId, cursor: pageParam, limit: PAGE_SIZE },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: q.length > 0,
    // The old results stay on screen while the next query loads
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}
