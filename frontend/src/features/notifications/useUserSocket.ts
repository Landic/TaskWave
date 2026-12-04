import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useSessionStore } from '@/features/auth/sessionStore';
import {
  addNotification,
  markReadInCache,
  notificationKeys,
  setUnread,
  useNotificationsLive,
} from '@/features/notifications/api';
import { refreshAccessToken } from '@/shared/api/client';
import type { Notification } from '@/shared/api/types';
import { RealtimeSocket, type ServerMessage } from '@/shared/realtime/socket';

interface ReadData {
  ids?: string[];
  all?: boolean;
  unread_count: number;
}

/** `/ws/me` while signed in: new notifications and the unread counter arrive live. */
export function useUserSocket(): void {
  const queryClient = useQueryClient();
  const userId = useSessionStore((state) => state.user?.id);

  useEffect(() => {
    if (!userId) return;
    const { setLive } = useNotificationsLive.getState();

    const onMessage = (message: ServerMessage, { reconnected }: { reconnected: boolean }) => {
      if (message.type === 'ready') {
        setUnread(queryClient, (message.data as { unread_count: number }).unread_count);
        if (reconnected) void queryClient.invalidateQueries({ queryKey: notificationKeys.list });
      } else if (message.type === 'notification.created') {
        addNotification(queryClient, (message.data as { notification: Notification }).notification);
      } else if (message.type === 'notification.read') {
        const data = message.data as ReadData;
        markReadInCache(queryClient, data.all ? 'all' : (data.ids ?? []), data.unread_count);
      }
    };

    const socket = new RealtimeSocket({
      path: '/ws/me',
      getToken: () => useSessionStore.getState().accessToken,
      refreshToken: refreshAccessToken,
      onMessage,
      // Polling covers the time without a connection
      onStatus: (status) => setLive(status === 'open'),
    });
    socket.start();
    return () => {
      socket.stop();
      setLive(false);
    };
  }, [userId, queryClient]);
}
