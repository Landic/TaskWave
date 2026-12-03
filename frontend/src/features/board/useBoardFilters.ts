import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  type BoardFilters,
} from '@/features/board/filters';

/** Board filters kept in the URL, so a filtered board can be shared or reloaded. */
export function useBoardFilters() {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  const filters = useMemo(() => {
    const parsed = filtersFromParams(new URLSearchParams(key));
    // Label and assignee filters need labels and members on card previews (T10)
    return { ...parsed, labels: [], assignedToMe: false };
  }, [key]);

  const setFilters = useCallback(
    (next: BoardFilters) =>
      setParams((current) => filtersToParams(next, current), { replace: true }),
    [setParams],
  );

  return { filters, setFilters, active: hasActiveFilters(filters) };
}

/** Current time, refreshed every minute: due chips and due filters change at midnight. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
