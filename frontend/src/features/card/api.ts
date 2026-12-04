import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';

import { cardToPreview, tempId } from '@/features/board/api';
import { boardKeys } from '@/features/boards/api';
import { apiRequest, uploadFile } from '@/shared/api/client';
import { isApiError } from '@/shared/api/errors';
import type {
  ActivityPage,
  Attachment,
  BoardDetail,
  Card,
  CardChecklists,
  CardUpdate,
  Checklist,
  ChecklistItem,
  Comment,
  CommentPage,
  Label,
  LabelColor,
  UserPublic,
} from '@/shared/api/types';
import { toast } from '@/shared/ui/toast';

export const cardKeys = {
  all: ['cards'] as const,
  detail: (id: string) => ['cards', id] as const,
  comments: (id: string) => ['cards', id, 'comments'] as const,
  activity: (id: string) => ['cards', id, 'activity'] as const,
};

export function errorText(error: unknown, fallback: string): string {
  return isApiError(error) && error.status < 500 ? error.message : fallback;
}

/** The full card (FR-CRD-02); public boards are readable without signing in. */
export function useCard(cardId: string, enabled = true) {
  return useQuery({
    queryKey: cardKeys.detail(cardId),
    queryFn: ({ signal }) => apiRequest<Card>(`/cards/${cardId}`, { signal }),
    enabled: enabled && Boolean(cardId),
  });
}

/** Writes the card and its tile on the board (an archived card leaves the board). */
export function writeCard(queryClient: QueryClient, card: Card): void {
  queryClient.setQueryData(cardKeys.detail(card.id), card);
  queryClient.setQueryData<BoardDetail>(boardKeys.detail(card.board_id), (board) =>
    board
      ? {
          ...board,
          lists: board.lists.map((list) => ({
            ...list,
            cards: card.is_archived
              ? list.cards.filter((item) => item.id !== card.id)
              : list.cards.map((item) => (item.id === card.id ? cardToPreview(card) : item)),
          })),
        }
      : board,
  );
}

interface CardMutationOptions<TVars, TData> {
  mutationFn: (vars: TVars) => Promise<TData>;
  /** Applied to the cached card (and its tile) before the request */
  optimistic?: (card: Card, vars: TVars) => Card;
  /** The card after the server answered */
  apply: (card: Card, data: TData, vars: TVars) => Card;
  errorMessage: string;
}

/** A change of one card: optimistic update of the card and its tile, rollback, error toast. */
function useCardMutation<TVars, TData>(
  card: Card,
  { mutationFn, optimistic, apply, errorMessage }: CardMutationOptions<TVars, TData>,
) {
  const queryClient = useQueryClient();
  const key = cardKeys.detail(card.id);
  return useMutation({
    mutationFn,
    onMutate: async (vars: TVars) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const previous = queryClient.getQueryData<Card>(key);
      const board = queryClient.getQueryData<BoardDetail>(boardKeys.detail(card.board_id));
      if (previous && optimistic) writeCard(queryClient, optimistic(previous, vars));
      return { previous, board };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      if (context?.board) queryClient.setQueryData(boardKeys.detail(card.board_id), context.board);
      toast.error(errorText(error, errorMessage));
    },
    onSuccess: (data, vars) => {
      const current = queryClient.getQueryData<Card>(key) ?? card;
      writeCard(queryClient, apply(current, data, vars));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: cardKeys.activity(card.id) });
    },
  });
}

// --- Fields -----------------------------------------------------------------------------------

export function useUpdateCard(card: Card) {
  return useCardMutation(card, {
    mutationFn: (changes: CardUpdate) =>
      apiRequest<Card>(`/cards/${card.id}`, { method: 'PATCH', body: changes }),
    optimistic: (current, changes) => {
      const next: Card = { ...current };
      if (changes.title != null) next.title = changes.title;
      if (changes.description != null) next.description = changes.description;
      if ('due_date' in changes) next.due_date = changes.due_date ?? null;
      if ('priority' in changes) next.priority = changes.priority ?? null;
      if (changes.cover_color != null) {
        next.cover_color = changes.cover_color;
        next.cover_attachment_id = null;
        next.cover_url = null;
      }
      if ('cover_color' in changes && changes.cover_color == null) next.cover_color = null;
      if (changes.is_archived != null) next.is_archived = changes.is_archived;
      return next;
    },
    apply: (_current, updated) => updated,
    errorMessage: 'Could not save the card. Please try again.',
  });
}

export function useToggleLabel(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ label, on }: { label: Label; on: boolean }) =>
      apiRequest<Card>(`/cards/${card.id}/labels/${label.id}`, { method: on ? 'PUT' : 'DELETE' }),
    optimistic: (current, { label, on }) => ({
      ...current,
      labels: on
        ? [...current.labels.filter((item) => item.id !== label.id), label]
        : current.labels.filter((item) => item.id !== label.id),
    }),
    apply: (_current, updated) => updated,
    errorMessage: 'Could not change the labels. Please try again.',
  });
}

export function useToggleMember(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ user, on }: { user: UserPublic; on: boolean }) =>
      apiRequest<Card>(`/cards/${card.id}/members/${user.id}`, { method: on ? 'PUT' : 'DELETE' }),
    optimistic: (current, { user, on }) => ({
      ...current,
      members: on
        ? [...current.members.filter((item) => item.id !== user.id), user]
        : current.members.filter((item) => item.id !== user.id),
    }),
    apply: (_current, updated) => updated,
    errorMessage: 'Could not change the assignees. Please try again.',
  });
}

// --- Checklists -------------------------------------------------------------------------------

const withChecklists = (current: Card, data: CardChecklists): Card => ({
  ...current,
  checklists: data.checklists,
});

function mapItems(card: Card, change: (item: ChecklistItem) => ChecklistItem | null): Card {
  return {
    ...card,
    checklists: card.checklists.map((checklist) => ({
      ...checklist,
      items: checklist.items.map(change).filter((item): item is ChecklistItem => item !== null),
    })),
  };
}

export function useCreateChecklist(card: Card) {
  return useCardMutation(card, {
    mutationFn: (title: string) =>
      apiRequest<CardChecklists>(`/cards/${card.id}/checklists`, {
        method: 'POST',
        body: { title },
      }),
    apply: withChecklists,
    errorMessage: 'Could not add the checklist. Please try again.',
  });
}

export function useUpdateChecklist(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ checklistId, title }: { checklistId: string; title: string }) =>
      apiRequest<CardChecklists>(`/checklists/${checklistId}`, {
        method: 'PATCH',
        body: { title },
      }),
    optimistic: (current, { checklistId, title }) => ({
      ...current,
      checklists: current.checklists.map((checklist) =>
        checklist.id === checklistId ? { ...checklist, title } : checklist,
      ),
    }),
    apply: withChecklists,
    errorMessage: 'Could not rename the checklist. Please try again.',
  });
}

export function useDeleteChecklist(card: Card) {
  return useCardMutation(card, {
    mutationFn: (checklistId: string) =>
      apiRequest<undefined>(`/checklists/${checklistId}`, { method: 'DELETE' }),
    optimistic: (current, checklistId) => ({
      ...current,
      checklists: current.checklists.filter((checklist) => checklist.id !== checklistId),
    }),
    apply: (current) => current,
    errorMessage: 'Could not delete the checklist. Please try again.',
  });
}

export function useCreateItem(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ checklist, text }: { checklist: Checklist; text: string }) =>
      apiRequest<CardChecklists>(`/checklists/${checklist.id}/items`, {
        method: 'POST',
        body: { text },
      }),
    optimistic: (current, { checklist, text }) => ({
      ...current,
      checklists: current.checklists.map((item) =>
        item.id === checklist.id
          ? {
              ...item,
              items: [
                ...item.items,
                {
                  id: tempId(),
                  checklist_id: item.id,
                  text,
                  is_done: false,
                  position: (item.items.at(-1)?.position ?? 0) + 1024,
                },
              ],
            }
          : item,
      ),
    }),
    apply: withChecklists,
    errorMessage: 'Could not add the item. Please try again.',
  });
}

export interface ItemChanges {
  text?: string;
  is_done?: boolean;
}

export function useUpdateItem(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ itemId, changes }: { itemId: string; changes: ItemChanges }) =>
      apiRequest<CardChecklists>(`/checklist-items/${itemId}`, {
        method: 'PATCH',
        body: changes,
      }),
    optimistic: (current, { itemId, changes }) =>
      mapItems(current, (item) => (item.id === itemId ? { ...item, ...changes } : item)),
    apply: withChecklists,
    errorMessage: 'Could not update the item. Please try again.',
  });
}

export function useDeleteItem(card: Card) {
  return useCardMutation(card, {
    mutationFn: (itemId: string) =>
      apiRequest<undefined>(`/checklist-items/${itemId}`, { method: 'DELETE' }),
    optimistic: (current, itemId) =>
      mapItems(current, (item) => (item.id === itemId ? null : item)),
    apply: (current) => current,
    errorMessage: 'Could not delete the item. Please try again.',
  });
}

// --- Attachments ------------------------------------------------------------------------------

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function useUploadAttachment(card: Card) {
  return useCardMutation(card, {
    mutationFn: ({ file, onProgress }: { file: File; onProgress: (value: number) => void }) =>
      uploadFile<Attachment>(`/cards/${card.id}/attachments`, file, { onProgress }),
    apply: (current, attachment) => ({
      ...current,
      attachments: [attachment, ...current.attachments.filter((a) => a.id !== attachment.id)],
    }),
    errorMessage: 'Could not upload the file. Please try again.',
  });
}

export function useDeleteAttachment(card: Card) {
  return useCardMutation(card, {
    mutationFn: (attachmentId: string) =>
      apiRequest<undefined>(`/attachments/${attachmentId}`, { method: 'DELETE' }),
    optimistic: (current, attachmentId) => ({
      ...current,
      attachments: current.attachments.filter((item) => item.id !== attachmentId),
      ...(current.cover_attachment_id === attachmentId
        ? { cover_attachment_id: null, cover_url: null }
        : {}),
    }),
    apply: (current) => current,
    errorMessage: 'Could not delete the attachment. Please try again.',
  });
}

// --- Comments ---------------------------------------------------------------------------------

export function useComments(cardId: string) {
  return useInfiniteQuery({
    queryKey: cardKeys.comments(cardId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest<CommentPage>(`/cards/${cardId}/comments`, {
        query: { cursor: pageParam, limit: 20 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

type CommentPages = InfiniteData<CommentPage, string | undefined>;

function mapComments(
  pages: CommentPages | undefined,
  change: (items: Comment[], index: number) => Comment[],
): CommentPages | undefined {
  if (!pages) return pages;
  return {
    ...pages,
    pages: pages.pages.map((page, index) => ({ ...page, items: change(page.items, index) })),
  };
}

export function useCommentMutations(card: Card) {
  const queryClient = useQueryClient();
  const key = cardKeys.comments(card.id);

  const shiftCount = (delta: number) => {
    const current = queryClient.getQueryData<Card>(cardKeys.detail(card.id));
    if (current) {
      writeCard(queryClient, {
        ...current,
        comments_count: Math.max(0, current.comments_count + delta),
      });
    }
  };
  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: cardKeys.activity(card.id) });
  };

  const create = useMutation({
    mutationFn: (text: string) =>
      apiRequest<Comment>(`/cards/${card.id}/comments`, { method: 'POST', body: { text } }),
    onSuccess: (comment) => {
      queryClient.setQueryData<CommentPages>(key, (pages) =>
        mapComments(pages, (items, index) => (index === 0 ? [comment, ...items] : items)),
      );
      shiftCount(1);
    },
    onError: (error) => toast.error(errorText(error, 'Could not post the comment.')),
    onSettled: settle,
  });

  const update = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      apiRequest<Comment>(`/comments/${id}`, { method: 'PATCH', body: { text } }),
    onSuccess: (comment) => {
      queryClient.setQueryData<CommentPages>(key, (pages) =>
        mapComments(pages, (items) =>
          items.map((item) => (item.id === comment.id ? comment : item)),
        ),
      );
    },
    onError: (error) => toast.error(errorText(error, 'Could not save the comment.')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest<undefined>(`/comments/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      queryClient.setQueryData<CommentPages>(key, (pages) =>
        mapComments(pages, (items) => items.filter((item) => item.id !== id)),
      );
      shiftCount(-1);
    },
    onError: (error) => toast.error(errorText(error, 'Could not delete the comment.')),
    onSettled: settle,
  });

  return { create, update, remove };
}

// --- History ----------------------------------------------------------------------------------

export function useCardActivity(cardId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: cardKeys.activity(cardId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest<ActivityPage>(`/cards/${cardId}/activity`, {
        query: { cursor: pageParam, limit: 20 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled,
  });
}

// --- Board labels -----------------------------------------------------------------------------

export function useLabelMutations(boardId: string) {
  const queryClient = useQueryClient();
  const key = boardKeys.detail(boardId);
  const setLabels = (change: (labels: Label[]) => Label[]) =>
    queryClient.setQueryData<BoardDetail>(key, (board) =>
      board ? { ...board, labels: change(board.labels) } : board,
    );
  // Label names and colors are shown inside open cards too
  const refreshCards = () => queryClient.invalidateQueries({ queryKey: cardKeys.all });

  const create = useMutation({
    mutationFn: (input: { name: string; color: LabelColor }) =>
      apiRequest<Label>(`/boards/${boardId}/labels`, { method: 'POST', body: input }),
    onSuccess: (label) => setLabels((labels) => [...labels, label]),
    onError: (error) => toast.error(errorText(error, 'Could not create the label.')),
  });

  const update = useMutation({
    mutationFn: ({ id, ...changes }: { id: string; name?: string; color?: LabelColor }) =>
      apiRequest<Label>(`/labels/${id}`, { method: 'PATCH', body: changes }),
    onSuccess: (label) => {
      setLabels((labels) => labels.map((item) => (item.id === label.id ? label : item)));
      void refreshCards();
    },
    onError: (error) => toast.error(errorText(error, 'Could not update the label.')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest<undefined>(`/labels/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      setLabels((labels) => labels.filter((item) => item.id !== id));
      queryClient.setQueryData<BoardDetail>(key, (board) =>
        board
          ? {
              ...board,
              lists: board.lists.map((list) => ({
                ...list,
                cards: list.cards.map((item) => ({
                  ...item,
                  label_ids: item.label_ids.filter((labelId) => labelId !== id),
                })),
              })),
            }
          : board,
      );
      void refreshCards();
    },
    onError: (error) => toast.error(errorText(error, 'Could not delete the label.')),
  });

  return { create, update, remove };
}

// --- Delete -----------------------------------------------------------------------------------

export function useDeleteCard(card: Card) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest<undefined>(`/cards/${card.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.setQueryData<BoardDetail>(boardKeys.detail(card.board_id), (board) =>
        board
          ? {
              ...board,
              lists: board.lists.map((list) => ({
                ...list,
                cards: list.cards.filter((item) => item.id !== card.id),
              })),
            }
          : board,
      );
      void queryClient.invalidateQueries({
        queryKey: boardKeys.all,
        predicate: (query) => query.queryKey[1] !== 'detail',
      });
    },
    onError: (error) => toast.error(errorText(error, 'Could not delete the card.')),
  });
}
