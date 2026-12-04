import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { create } from 'zustand';

import { apiRequest } from '@/shared/api/client';
import type { Notification, NotificationPage } from '@/shared/api/types';
import { toast } from '@/shared/ui/toast';

export const notificationKeys = {
  all: ['notifications'] as const,
  list: ['notifications', 'list'] as const,
  unread: ['notifications', 'unread'] as const,
};

const PAGE_SIZE = 20;
/** Without the live connection the counter is polled */
export const POLL_INTERVAL_MS = 30_000;

/** Whether `/ws/me` is connected (then the counter needs no polling). */
export const useNotificationsLive = create<{ live: boolean; setLive: (live: boolean) => void }>()(
  (set) => ({ live: false, setLive: (live) => set({ live }) }),
);

type Pages = InfiniteData<NotificationPage, string | undefined>;

export function useNotifications(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<NotificationPage>('/notifications', {
        query: { cursor: pageParam, limit: PAGE_SIZE },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled,
  });
}

export function useUnreadCount() {
  const live = useNotificationsLive((state) => state.live);
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: async ({ signal }) =>
      (await apiRequest<NotificationPage>('/notifications', { query: { limit: 1 }, signal }))
        .unread_count,
    refetchInterval: live ? false : POLL_INTERVAL_MS,
    // The socket keeps it current
    staleTime: live ? Number.POSITIVE_INFINITY : 0,
  });
}

function updateItems(queryClient: QueryClient, change: (item: Notification) => Notification): void {
  queryClient.setQueryData<Pages>(notificationKeys.list, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({ ...page, items: page.items.map(change) })),
        }
      : data,
  );
}

export function setUnread(queryClient: QueryClient, count: number): void {
  queryClient.setQueryData(notificationKeys.unread, count);
}

/** A new notification from `/ws/me` goes on top of the loaded list. */
export function addNotification(queryClient: QueryClient, item: Notification): void {
  const data = queryClient.getQueryData<Pages>(notificationKeys.list);
  const known = data?.pages.some((page) => page.items.some((other) => other.id === item.id));
  if (known) return;
  const first = data?.pages[0];
  if (data && first) {
    queryClient.setQueryData<Pages>(notificationKeys.list, {
      ...data,
      pages: [{ ...first, items: [item, ...first.items] }, ...data.pages.slice(1)],
    });
  }
  if (!item.is_read) {
    queryClient.setQueryData<number>(notificationKeys.unread, (count) => (count ?? 0) + 1);
  }
}

/** Marks notifications read in the cache: the given ids, or all. */
export function markReadInCache(
  queryClient: QueryClient,
  ids: string[] | 'all',
  unreadCount?: number,
): void {
  const wanted = ids === 'all' ? null : new Set(ids);
  updateItems(queryClient, (item) =>
    !item.is_read && (wanted === null || wanted.has(item.id)) ? { ...item, is_read: true } : item,
  );
  if (unreadCount !== undefined) setUnread(queryClient, unreadCount);
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<Notification>(`/notifications/${id}/read`, { method: 'POST' }),
    onMutate: (id) => {
      const before = queryClient
        .getQueryData<Pages>(notificationKeys.list)
        ?.pages.some((page) => page.items.some((item) => item.id === id && !item.is_read));
      markReadInCache(queryClient, [id]);
      if (before) {
        queryClient.setQueryData<number>(notificationKeys.unread, (count) =>
          Math.max(0, (count ?? 1) - 1),
        );
      }
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest<{ unread_count: number }>('/notifications/read-all', { method: 'POST' }),
    onMutate: () => markReadInCache(queryClient, 'all', 0),
    onError: () => {
      toast.error('Could not mark notifications as read. Please try again.');
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}
