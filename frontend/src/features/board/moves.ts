import { isTemp } from '@/features/board/temp';
import type { BoardDetail, BoardListWithCards, CardPreview } from '@/shared/api/types';

/** Mirrors the server (`services/ordering.py`): the item goes after `after_id`, else before
 * `before_id`, else at the end. */
export interface Anchor {
  before_id: string | null;
  after_id: string | null;
}

const GAP = 1024;

const isSaved = (id: string) => !isTemp(id);

/**
 * Neighbors of the item at `index` in `ids` (the order after the move). Items not saved yet
 * are skipped: the server does not know them.
 */
export function anchorFor(ids: readonly string[], index: number): Anchor {
  const after = ids.slice(0, index).findLast(isSaved) ?? null;
  const before = after ? null : (ids.slice(index + 1).find(isSaved) ?? null);
  return { after_id: after, before_id: before };
}

/** Where the anchor puts a new item among `items`; unknown neighbors mean the end. */
export function anchorIndex(items: readonly { id: string }[], anchor: Anchor): number {
  if (anchor.after_id) {
    const index = items.findIndex((item) => item.id === anchor.after_id);
    if (index >= 0) return index + 1;
  } else if (anchor.before_id) {
    const index = items.findIndex((item) => item.id === anchor.before_id);
    if (index >= 0) return index;
  }
  return items.length;
}

function positionAt(items: readonly { position: number }[], index: number): number {
  const prev = items[index - 1]?.position;
  const next = items[index]?.position;
  if (next === undefined) return (prev ?? 0) + GAP;
  return ((prev ?? 0) + next) / 2;
}

function insert<T extends { id: string; position: number }>(
  items: readonly T[],
  item: T,
  anchor: Anchor,
): T[] {
  const rest = items.filter((other) => other.id !== item.id);
  const index = anchorIndex(rest, anchor);
  const placed = { ...item, position: positionAt(rest, index) };
  return [...rest.slice(0, index), placed, ...rest.slice(index)];
}

export function findCard(
  board: BoardDetail,
  cardId: string,
): { list: BoardListWithCards; card: CardPreview } | null {
  for (const list of board.lists) {
    const card = list.cards.find((item) => item.id === cardId);
    if (card) return { list, card };
  }
  return null;
}

/** The board with a card moved to `listId` next to its anchor (optimistic update). */
export function moveCard(
  board: BoardDetail,
  cardId: string,
  listId: string,
  anchor: Anchor,
): BoardDetail {
  const found = findCard(board, cardId);
  if (!found || !board.lists.some((list) => list.id === listId)) return board;
  const moved = { ...found.card, list_id: listId };
  return {
    ...board,
    lists: board.lists.map((list) => {
      if (list.id === listId) return { ...list, cards: insert(list.cards, moved, anchor) };
      if (list.id === found.list.id) {
        return { ...list, cards: list.cards.filter((card) => card.id !== cardId) };
      }
      return list;
    }),
  };
}

/** The board with a list moved next to its anchor (optimistic update). */
export function moveList(board: BoardDetail, listId: string, anchor: Anchor): BoardDetail {
  const list = board.lists.find((item) => item.id === listId);
  return list ? { ...board, lists: insert(board.lists, list, anchor) } : board;
}
