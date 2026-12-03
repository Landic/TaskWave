import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { apiRequest } from '@/shared/api/client';
import type { Board, BoardDetail } from '@/shared/api/types';
import { toast } from '@/shared/ui/toast';

export const boardKeys = {
  all: ['boards'] as const,
  workspace: (workspaceId: string, archived = false) =>
    ['boards', 'workspace', workspaceId, { archived }] as const,
  favorites: ['boards', 'favorites'] as const,
  shared: ['boards', 'shared'] as const,
  detail: (id: string) => ['boards', 'detail', id] as const,
};

export interface BoardInput {
  title: string;
  description?: string;
  background?: string;
  is_public?: boolean;
}

export type BoardChanges = Partial<BoardInput> & { is_archived?: boolean };

export function useWorkspaceBoards(workspaceId: string, archived = false, enabled = true) {
  return useQuery({
    queryKey: boardKeys.workspace(workspaceId, archived),
    queryFn: ({ signal }) =>
      apiRequest<Board[]>(`/workspaces/${workspaceId}/boards`, {
        signal,
        query: { archived: archived || undefined },
      }),
    enabled,
  });
}

export function useFavoriteBoards() {
  return useQuery({
    queryKey: boardKeys.favorites,
    queryFn: ({ signal }) => apiRequest<Board[]>('/boards/favorites', { signal }),
  });
}

export function useSharedBoards() {
  return useQuery({
    queryKey: boardKeys.shared,
    queryFn: ({ signal }) => apiRequest<Board[]>('/boards/shared', { signal }),
  });
}

/** The board with its lists, cards and people. */
export function useBoard(id: string, enabled = true) {
  return useQuery({
    queryKey: boardKeys.detail(id),
    queryFn: ({ signal }) => apiRequest<BoardDetail>(`/boards/${id}`, { signal }),
    enabled,
  });
}

export function useCreateBoard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, ...body }: BoardInput & { workspaceId: string }) =>
      apiRequest<Board>(`/workspaces/${workspaceId}/boards`, { method: 'POST', body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: boardKeys.all });
    },
  });
}

export function useUpdateBoard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: BoardChanges & { id: string }) =>
      apiRequest<Board>(`/boards/${id}`, { method: 'PATCH', body }),
    onSuccess: (board) => {
      // PATCH returns the summary: keep the loaded lists and cards
      queryClient.setQueryData<BoardDetail>(boardKeys.detail(board.id), (current) =>
        current ? { ...current, ...board } : current,
      );
      // Lists refresh in the background: the dialog closes as soon as the board is saved
      void queryClient.invalidateQueries({
        queryKey: boardKeys.all,
        predicate: (query) => query.queryKey[2] !== board.id,
      });
    },
  });
}

export function useDeleteBoard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiRequest<undefined>(`/boards/${id}`, { method: 'DELETE' }),
    onSuccess: async (_data, id) => {
      queryClient.removeQueries({ queryKey: boardKeys.detail(id) });
      await queryClient.invalidateQueries({ queryKey: boardKeys.all });
    },
  });
}

function patchBoardCaches(data: unknown, key: QueryKey, board: Board, favorite: boolean): unknown {
  const isFavoritesList = JSON.stringify(key) === JSON.stringify(boardKeys.favorites);
  if (Array.isArray(data)) {
    const boards = data as Board[];
    if (isFavoritesList) {
      return favorite
        ? boards.some((b) => b.id === board.id)
          ? boards
          : [...boards, { ...board, is_favorite: true }]
        : boards.filter((b) => b.id !== board.id);
    }
    return boards.map((b) => (b.id === board.id ? { ...b, is_favorite: favorite } : b));
  }
  if (data && typeof data === 'object' && (data as Board).id === board.id) {
    return { ...(data as Board), is_favorite: favorite };
  }
  return data;
}

/** Star toggle with an optimistic update of every cached board list. */
export function useToggleFavorite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ board, favorite }: { board: Board; favorite: boolean }) =>
      apiRequest<undefined>(`/boards/${board.id}/favorite`, {
        method: favorite ? 'PUT' : 'DELETE',
      }),
    onMutate: async ({ board, favorite }) => {
      await queryClient.cancelQueries({ queryKey: boardKeys.all });
      const snapshot = queryClient.getQueriesData({ queryKey: boardKeys.all });
      for (const [key, data] of snapshot) {
        queryClient.setQueryData(key, patchBoardCaches(data, key, board, favorite));
      }
      return { snapshot };
    },
    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.snapshot ?? []) queryClient.setQueryData(key, data);
      toast.error('Could not update favorites. Please try again.');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardKeys.all }),
  });
}
