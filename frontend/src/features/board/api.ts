import { useMutation, useQueryClient } from '@tanstack/react-query';

import { moveCard, moveList, type Anchor } from '@/features/board/moves';
import { boardKeys } from '@/features/boards/api';
import { apiRequest } from '@/shared/api/client';
import { isApiError } from '@/shared/api/errors';
import type {
  BoardDetail,
  BoardListOut,
  BoardListWithCards,
  Card,
  CardMoveResult,
  CardPreview,
} from '@/shared/api/types';
import { toast } from '@/shared/ui/toast';

export { isTemp, tempId } from '@/features/board/temp';

const GAP = 1024;

function byPosition<T extends { position: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.position - b.position);
}

function lastPosition(items: { position: number }[]): number {
  return items.reduce((max, item) => Math.max(max, item.position), 0);
}

export function cardToPreview(card: Card): CardPreview {
  return {
    id: card.id,
    list_id: card.list_id,
    title: card.title,
    position: card.position,
    due_date: card.due_date,
    priority: card.priority,
    cover_url: card.cover_url,
    cover_color: card.cover_color,
    has_description: card.description.trim().length > 0,
    is_archived: card.is_archived,
    label_ids: card.labels.map((label) => label.id),
    member_ids: card.members.map((member) => member.id),
    checklist_done: card.checklists.reduce(
      (sum, checklist) => sum + checklist.items.filter((item) => item.is_done).length,
      0,
    ),
    checklist_total: card.checklists.reduce((sum, checklist) => sum + checklist.items.length, 0),
    comments_count: card.comments_count,
    attachments_count: card.attachments.length,
  };
}

function mapList(
  board: BoardDetail,
  listId: string,
  change: (list: BoardListWithCards) => BoardListWithCards,
): BoardDetail {
  return { ...board, lists: board.lists.map((list) => (list.id === listId ? change(list) : list)) };
}

function errorText(error: unknown, fallback: string): string {
  return isApiError(error) && error.status < 500 ? error.message : fallback;
}

interface BoardMutationOptions<TVars, TData> {
  mutationFn: (vars: TVars) => Promise<TData>;
  /** Applied to the cached board before the request */
  optimistic?: (board: BoardDetail, vars: TVars) => BoardDetail;
  /** Applied to the cached board with the server response */
  reconcile?: (board: BoardDetail, data: TData, vars: TVars) => BoardDetail;
  errorMessage: string;
}

/**
 * A change of board content with an optimistic cache update, rollback and an error toast.
 * The board is refetched once no other change of it is in flight.
 */
function useBoardMutation<TVars, TData>(
  boardId: string,
  { mutationFn, optimistic, reconcile, errorMessage }: BoardMutationOptions<TVars, TData>,
) {
  const queryClient = useQueryClient();
  const key = boardKeys.detail(boardId);
  const mutationKey = ['board-content', boardId];
  return useMutation({
    mutationKey,
    mutationFn,
    onMutate: async (vars: TVars) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<BoardDetail>(key);
      if (previous && optimistic) queryClient.setQueryData(key, optimistic(previous, vars));
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast.error(errorText(error, errorMessage));
    },
    onSuccess: (data, vars) => {
      if (reconcile) {
        queryClient.setQueryData<BoardDetail>(key, (board) =>
          board ? reconcile(board, data, vars) : board,
        );
      }
    },
    onSettled: () => {
      // Card counts on board tiles
      void queryClient.invalidateQueries({
        queryKey: boardKeys.all,
        predicate: (query) => query.queryKey[1] !== 'detail',
      });
      if (queryClient.isMutating({ mutationKey }) === 1) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

// --- Lists ------------------------------------------------------------------------------------

export function useCreateList(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: ({ title }: { title: string; tempId: string }) =>
      apiRequest<BoardListOut>(`/boards/${boardId}/lists`, { method: 'POST', body: { title } }),
    optimistic: (board, { title, tempId: id }) => ({
      ...board,
      lists: [
        ...board.lists,
        {
          id,
          board_id: boardId,
          title,
          position: lastPosition(board.lists) + GAP,
          wip_limit: null,
          is_archived: false,
          created_at: new Date().toISOString(),
          cards: [],
        },
      ],
    }),
    reconcile: (board, created, { tempId: id }) => ({
      ...board,
      lists: byPosition(
        board.lists.map((list) => (list.id === id ? { ...created, cards: list.cards } : list)),
      ),
    }),
    errorMessage: 'Could not add the list. Please try again.',
  });
}

export interface ListChanges {
  title?: string;
  wip_limit?: number | null;
  is_archived?: boolean;
}

export function useMoveList(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: ({ listId, anchor }: { listId: string; anchor: Anchor }) =>
      // Both keys are sent: `null` in both means "to the end"
      apiRequest<BoardListOut>(`/lists/${listId}`, { method: 'PATCH', body: anchor }),
    optimistic: (board, { listId, anchor }) => moveList(board, listId, anchor),
    reconcile: (board, updated) =>
      mapList(board, updated.id, (list) => ({ ...list, position: updated.position })),
    errorMessage: 'Could not move the list. Please try again.',
  });
}

export function useUpdateList(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: ({ listId, changes }: { listId: string; changes: ListChanges }) =>
      apiRequest<BoardListOut>(`/lists/${listId}`, { method: 'PATCH', body: changes }),
    optimistic: (board, { listId, changes }) =>
      changes.is_archived
        ? { ...board, lists: board.lists.filter((list) => list.id !== listId) }
        : mapList(board, listId, (list) => ({ ...list, ...changes })),
    reconcile: (board, updated) =>
      updated.is_archived
        ? board
        : mapList(board, updated.id, (list) => ({ ...updated, cards: list.cards })),
    errorMessage: 'Could not update the list. Please try again.',
  });
}

export function useDeleteList(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: (listId: string) => apiRequest<undefined>(`/lists/${listId}`, { method: 'DELETE' }),
    optimistic: (board, listId) => ({
      ...board,
      lists: board.lists.filter((list) => list.id !== listId),
    }),
    errorMessage: 'Could not delete the list. Please try again.',
  });
}

// --- Cards ------------------------------------------------------------------------------------

export function useCreateCard(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: ({ listId, title }: { listId: string; title: string; tempId: string }) =>
      apiRequest<Card>(`/lists/${listId}/cards`, { method: 'POST', body: { title } }),
    optimistic: (board, { listId, title, tempId: id }) =>
      mapList(board, listId, (list) => ({
        ...list,
        cards: [
          ...list.cards,
          {
            id,
            list_id: listId,
            title,
            position: lastPosition(list.cards) + GAP,
            due_date: null,
            priority: null,
            cover_url: null,
            cover_color: null,
            has_description: false,
            is_archived: false,
            label_ids: [],
            member_ids: [],
            checklist_done: 0,
            checklist_total: 0,
            comments_count: 0,
            attachments_count: 0,
          },
        ],
      })),
    reconcile: (board, card, { listId, tempId: id }) =>
      mapList(board, listId, (list) => ({
        ...list,
        cards: byPosition(list.cards.map((item) => (item.id === id ? cardToPreview(card) : item))),
      })),
    errorMessage: 'Could not add the card. Please try again.',
  });
}

export interface CardMoveVars {
  cardId: string;
  listId: string;
  anchor: Anchor;
}

export function useMoveCard(boardId: string) {
  return useBoardMutation(boardId, {
    mutationFn: ({ cardId, listId, anchor }: CardMoveVars) =>
      apiRequest<CardMoveResult>(`/cards/${cardId}/move`, {
        method: 'POST',
        body: { list_id: listId, ...anchor },
      }),
    optimistic: (board, { cardId, listId, anchor }) => moveCard(board, cardId, listId, anchor),
    reconcile: (board, { card, renumbered }) => {
      const positions = new Map(renumbered.map((item) => [item.id, item.position]));
      positions.set(card.id, card.position);
      return mapList(board, card.list_id, (list) => ({
        ...list,
        cards: byPosition(
          list.cards.map((item) => {
            const position = positions.get(item.id);
            return position === undefined ? item : { ...item, position };
          }),
        ),
      }));
    },
    errorMessage: 'Could not move the card. Please try again.',
  });
}
