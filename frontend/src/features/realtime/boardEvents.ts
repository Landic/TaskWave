/**
 * Board events from `/ws/boards/{id}` applied to the cached board.
 *
 * Every change is idempotent (the same event twice gives the same board) and works on whatever
 * the cache holds: when the board does not have what an event refers to, the caller refetches.
 */
import type {
  BoardDetail,
  BoardListOut,
  BoardListWithCards,
  CardPreview,
  Label,
} from '@/shared/api/types';

interface Position {
  id: string;
  position: number;
}

type BoardFields = Pick<
  BoardDetail,
  'title' | 'description' | 'background' | 'is_public' | 'is_archived'
>;

export type BoardEvent =
  | { type: 'card.created'; data: { card: CardPreview; renumbered?: Position[] } }
  | { type: 'card.updated'; data: { card: CardPreview } }
  | {
      type: 'card.moved';
      data: {
        card_id: string;
        from_list_id: string;
        to_list_id: string;
        position: number;
        renumbered?: Position[];
      };
    }
  | { type: 'card.deleted'; data: { card_id: string } }
  | { type: 'list.created'; data: { list: BoardListOut; renumbered?: Position[] } }
  | { type: 'list.updated'; data: { list: BoardListOut } }
  | { type: 'list.moved'; data: { list_id: string; position: number; renumbered?: Position[] } }
  | { type: 'list.deleted'; data: { list_id: string } }
  | { type: 'label.created' | 'label.updated'; data: { label: Label } }
  | { type: 'label.deleted'; data: { label_id: string } }
  | { type: 'board.updated'; data: { board: BoardFields & { id: string } } };

/** `refetch`: the cache cannot follow the event (e.g. a restored list comes with its cards) */
export type ApplyResult = BoardDetail | 'refetch' | 'unchanged';

/** Events about people: the board's member list is reloaded. */
export const REFETCH_EVENTS = new Set(['member.joined', 'member.updated', 'member.removed']);

const byPosition = <T extends { position: number }>(items: T[]): T[] =>
  [...items].sort((a, b) => a.position - b.position);

function renumber<T extends Position>(items: T[], renumbered: Position[] | undefined): T[] {
  if (!renumbered?.length) return items;
  const positions = new Map(renumbered.map((item) => [item.id, item.position]));
  return items.map((item) => {
    const position = positions.get(item.id);
    return position === undefined ? item : { ...item, position };
  });
}

function withoutCard(lists: BoardListWithCards[], cardId: string): BoardListWithCards[] {
  return lists.map((list) =>
    list.cards.some((card) => card.id === cardId)
      ? { ...list, cards: list.cards.filter((card) => card.id !== cardId) }
      : list,
  );
}

function findCard(board: BoardDetail, cardId: string): CardPreview | undefined {
  for (const list of board.lists) {
    const card = list.cards.find((item) => item.id === cardId);
    if (card) return card;
  }
  return undefined;
}

/** Puts the card into its list (replacing an older copy anywhere on the board). */
function placeCard(
  board: BoardDetail,
  card: CardPreview,
  renumbered?: Position[],
): BoardDetail | 'refetch' {
  if (!board.lists.some((list) => list.id === card.list_id)) return 'refetch';
  const lists = withoutCard(board.lists, card.id).map((list) =>
    list.id === card.list_id
      ? { ...list, cards: byPosition(renumber([...list.cards, card], renumbered)) }
      : list,
  );
  return { ...board, lists };
}

export function applyBoardEvent(board: BoardDetail, event: BoardEvent): ApplyResult {
  switch (event.type) {
    case 'card.created':
      return placeCard(board, event.data.card, event.data.renumbered);

    case 'card.updated': {
      const { card } = event.data;
      if (card.is_archived) {
        return findCard(board, card.id)
          ? { ...board, lists: withoutCard(board.lists, card.id) }
          : 'unchanged';
      }
      return placeCard(board, card);
    }

    case 'card.moved': {
      const { card_id, to_list_id, position, renumbered } = event.data;
      const card = findCard(board, card_id);
      if (!card) return 'refetch';
      return placeCard(board, { ...card, list_id: to_list_id, position }, renumbered);
    }

    case 'card.deleted':
      return findCard(board, event.data.card_id)
        ? { ...board, lists: withoutCard(board.lists, event.data.card_id) }
        : 'unchanged';

    case 'list.created': {
      const { list, renumbered } = event.data;
      const existing = board.lists.find((item) => item.id === list.id);
      const others = board.lists.filter((item) => item.id !== list.id);
      const added = { ...list, cards: existing?.cards ?? [] };
      return { ...board, lists: byPosition(renumber([...others, added], renumbered)) };
    }

    case 'list.updated': {
      const { list } = event.data;
      const existing = board.lists.find((item) => item.id === list.id);
      if (list.is_archived) {
        return existing
          ? { ...board, lists: board.lists.filter((item) => item.id !== list.id) }
          : 'unchanged';
      }
      // A list restored from the archive: its cards are not in the event
      if (!existing) return 'refetch';
      return {
        ...board,
        lists: byPosition(
          board.lists.map((item) => (item.id === list.id ? { ...list, cards: item.cards } : item)),
        ),
      };
    }

    case 'list.moved': {
      const { list_id, position, renumbered } = event.data;
      if (!board.lists.some((list) => list.id === list_id)) return 'refetch';
      const lists = board.lists.map((list) => (list.id === list_id ? { ...list, position } : list));
      return { ...board, lists: byPosition(renumber(lists, renumbered)) };
    }

    case 'list.deleted':
      return board.lists.some((list) => list.id === event.data.list_id)
        ? { ...board, lists: board.lists.filter((list) => list.id !== event.data.list_id) }
        : 'unchanged';

    case 'label.created':
    case 'label.updated': {
      const { label } = event.data;
      const exists = board.labels.some((item) => item.id === label.id);
      return {
        ...board,
        labels: exists
          ? board.labels.map((item) => (item.id === label.id ? label : item))
          : [...board.labels, label],
      };
    }

    case 'label.deleted': {
      const labelId = event.data.label_id;
      return {
        ...board,
        labels: board.labels.filter((label) => label.id !== labelId),
        lists: board.lists.map((list) => ({
          ...list,
          cards: list.cards.map((card) =>
            card.label_ids.includes(labelId)
              ? { ...card, label_ids: card.label_ids.filter((id) => id !== labelId) }
              : card,
          ),
        })),
      };
    }

    case 'board.updated': {
      const { title, description, background, is_public, is_archived } = event.data.board;
      return { ...board, title, description, background, is_public, is_archived };
    }
  }
}

const BOARD_EVENT_TYPES = new Set<string>([
  'card.created',
  'card.updated',
  'card.moved',
  'card.deleted',
  'list.created',
  'list.updated',
  'list.moved',
  'list.deleted',
  'label.created',
  'label.updated',
  'label.deleted',
  'board.updated',
]);

export function isBoardEvent(event: { type: string }): event is BoardEvent {
  return BOARD_EVENT_TYPES.has(event.type);
}

/** The card an event is about (for an open card window), if any. */
export function eventCardId(type: string, data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  const nested = (key: string): string | null => {
    const value = record[key];
    if (typeof value !== 'object' || value === null) return null;
    const inner = value as Record<string, unknown>;
    const id = key === 'card' ? inner.id : inner.card_id;
    return typeof id === 'string' ? id : null;
  };
  if (typeof record.card_id === 'string') return record.card_id;
  if (type.startsWith('card.')) return nested('card');
  if (type.startsWith('comment.')) return nested('comment');
  if (type.startsWith('attachment.')) return nested('attachment');
  return null;
}
