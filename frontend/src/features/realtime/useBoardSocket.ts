import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { useSessionStore } from '@/features/auth/sessionStore';
import { boardKeys } from '@/features/boards/api';
import { cardKeys } from '@/features/card/api';
import {
  applyBoardEvent,
  eventCardId,
  isBoardEvent,
  REFETCH_EVENTS,
  type BoardEvent,
} from '@/features/realtime/boardEvents';
import { isOwnMutation, refreshAccessToken } from '@/shared/api/client';
import type { BoardDetail, Card, Checklist, PresenceUser } from '@/shared/api/types';
import {
  CloseCode,
  RealtimeSocket,
  type ServerMessage,
  type SocketStatus,
} from '@/shared/realtime/socket';
import { toast } from '@/shared/ui/toast';

export interface BoardRealtime {
  status: SocketStatus;
  /** People with the board open, by name */
  online: PresenceUser[];
}

function presenceUsers(data: unknown): PresenceUser[] {
  const users = (data as { users?: PresenceUser[] } | undefined)?.users;
  return Array.isArray(users) ? users : [];
}

/** Keeps an open card window in step with changes made by others. */
function refreshCard(queryClient: QueryClient, message: ServerMessage, cardId: string): void {
  if (message.type === 'checklist.updated') {
    const { checklists } = message.data as { checklists: Checklist[] };
    queryClient.setQueryData<Card>(cardKeys.detail(cardId), (card) =>
      card ? { ...card, checklists } : card,
    );
    return;
  }
  // The card, its comments and history; only what is on screen is fetched again
  void queryClient.invalidateQueries({ queryKey: cardKeys.detail(cardId) });
}

function moveToast(board: BoardDetail, event: BoardEvent, actor: string): void {
  if (event.type !== 'card.moved') return;
  const { card_id, from_list_id, to_list_id } = event.data;
  if (from_list_id === to_list_id) return;
  const card = board.lists.flatMap((list) => list.cards).find((item) => item.id === card_id);
  const list = board.lists.find((item) => item.id === to_list_id);
  if (card && list) toast.info(`${actor} moved “${card.title}” to “${list.title}”`);
}

/**
 * Live board: applies other people's changes to the cached board and tracks who is online.
 * After a lost connection the board is loaded again (events sent meanwhile are not replayed).
 */
export function useBoardSocket(boardId: string): BoardRealtime {
  const queryClient = useQueryClient();
  const signedIn = useSessionStore((state) => state.status === 'authenticated');
  // State of the current connection; a new board (or session) starts from scratch
  const connection = `${boardId}:${signedIn}`;
  const [state, setState] = useState<BoardRealtime & { connection: string }>({
    connection,
    status: 'connecting',
    online: [],
  });

  useEffect(() => {
    const update = (change: Partial<BoardRealtime>) =>
      setState((current) => ({
        ...(current.connection === connection
          ? current
          : { connection, status: 'connecting' as const, online: [] }),
        ...change,
      }));
    const setOnline = (online: PresenceUser[]) => update({ online });
    const key = boardKeys.detail(boardId);
    const refetchBoard = () => void queryClient.invalidateQueries({ queryKey: key, exact: true });

    const onMessage = (message: ServerMessage, { reconnected }: { reconnected: boolean }) => {
      if (message.type === 'ready' || message.type === 'presence.update') {
        setOnline(presenceUsers(message.data));
        if (reconnected) {
          refetchBoard();
          void queryClient.invalidateQueries({ queryKey: cardKeys.all });
        }
        return;
      }
      // This tab's own changes are already in the cache
      if (isOwnMutation(message.client_mutation_id)) return;

      const cardId = eventCardId(message.type, message.data);
      if (cardId) refreshCard(queryClient, message, cardId);
      if (REFETCH_EVENTS.has(message.type)) {
        refetchBoard();
        return;
      }
      const actor = message.actor;
      if (!isBoardEvent(message)) return;
      const board = queryClient.getQueryData<BoardDetail>(key);
      if (!board) return;

      if (actor && actor.id !== useSessionStore.getState().user?.id) {
        moveToast(board, message, actor.name);
      }
      const result = applyBoardEvent(board, message);
      if (result === 'refetch') {
        refetchBoard();
      } else if (result !== 'unchanged') {
        queryClient.setQueryData(key, result);
        // A response already on its way may predate this event
        if (queryClient.isFetching({ queryKey: key, exact: true })) refetchBoard();
      }
    };

    const onClosed = (code: number) => {
      if (code === CloseCode.FORBIDDEN) toast.error('You no longer have access to this board.');
      if (code === CloseCode.NOT_FOUND) toast.info('This board was deleted.');
      // The board page shows what happened
      refetchBoard();
    };

    const socket = new RealtimeSocket({
      path: `/ws/boards/${boardId}`,
      getToken: () => useSessionStore.getState().accessToken,
      refreshToken: refreshAccessToken,
      onMessage,
      onStatus: (status) => update({ status }),
      onClosed,
    });
    socket.start();
    return () => socket.stop();
  }, [boardId, connection, queryClient]);

  return state.connection === connection
    ? { status: state.status, online: state.online }
    : { status: 'connecting', online: [] };
}
