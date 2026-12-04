import {
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useMemo, useState } from 'react';

import { useMoveCard, useMoveList } from '@/features/board/api';
import { anchorFor } from '@/features/board/moves';
import type { BoardDetail, BoardListWithCards, CardPreview } from '@/shared/api/types';

/** A list with the cards shown in it (after filters). */
export interface Column {
  list: BoardListWithCards;
  cards: CardPreview[];
}

export type DragData =
  { type: 'card'; listId: string } | { type: 'list' } | { type: 'tab'; listId: string };

interface DragState {
  type: 'card' | 'list';
  id: string;
  /** Columns as the user rearranges them while dragging */
  columns: Column[];
  /** Board lists when the drag started: the drag view is kept until the cache changes */
  source: BoardListWithCards[];
  settling: boolean;
}

const typeOf = (data: unknown) => (data as DragData | undefined)?.type;

function columnOf(columns: Column[], id: UniqueIdentifier, data?: unknown): number {
  const parsed = data as DragData | undefined;
  if (parsed?.type === 'list') return columns.findIndex((column) => column.list.id === id);
  if (parsed?.type === 'tab')
    return columns.findIndex((column) => column.list.id === parsed.listId);
  return columns.findIndex((column) => column.cards.some((card) => card.id === id));
}

/**
 * Lists collide with lists only. Cards prefer a list tab under the pointer (mobile), then the
 * card closest to them inside the list under the pointer, then that (maybe empty) list.
 */
export const collisionDetection: CollisionDetection = (args) => {
  const { active, droppableContainers } = args;
  const ofType = (type: DragData['type']) =>
    droppableContainers.filter((container) => typeOf(container.data.current) === type);

  if (typeOf(active.data.current) === 'list') {
    return closestCenter({ ...args, droppableContainers: ofType('list') });
  }
  const tabs = pointerWithin({ ...args, droppableContainers: ofType('tab') });
  if (tabs.length > 0) return tabs;

  const listContainers = ofType('list');
  const [list] = pointerWithin({ ...args, droppableContainers: listContainers }).length
    ? pointerWithin({ ...args, droppableContainers: listContainers })
    : rectIntersection({ ...args, droppableContainers: listContainers });
  if (!list) return [];
  const cards = ofType('card').filter((container) => {
    const data = container.data.current as DragData;
    return data.type === 'card' && data.listId === list.id;
  });
  const [card] = closestCenter({ ...args, droppableContainers: cards });
  return card ? [card] : [list];
};

function titles(columns: Column[]): Map<UniqueIdentifier, string> {
  const map = new Map<UniqueIdentifier, string>();
  for (const { list, cards } of columns) {
    map.set(list.id, list.title);
    map.set(`tab:${list.id}`, list.title);
    for (const card of cards) map.set(card.id, card.title);
  }
  return map;
}

/** Drag and drop of lists and cards with optimistic moves (ARCHITECTURE.md §8, DnD). */
export function useBoardDnd(
  board: BoardDetail,
  columns: Column[],
  /** Called after a card is dropped on a list tab (mobile) */
  onDropOnTab?: (listId: string) => void,
) {
  const moveCard = useMoveCard(board.id);
  const moveList = useMoveList(board.id);
  const [drag, setDrag] = useState<DragState | null>(null);

  // The drag view stays until the optimistic update reaches the cache, so nothing flickers
  const dragView = drag && (!drag.settling || drag.source === board.lists) ? drag : null;
  if (drag && !dragView) setDrag(null);
  const shown = dragView?.columns ?? columns;

  const sensors = useSensors(
    // A small threshold keeps clicks on cards working (the card modal, T12)
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: hold for 250 ms, so swiping still scrolls the board
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    // Space starts a keyboard drag; Enter is left to open the card
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter'],
      },
    }),
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    const type = typeOf(active.data.current);
    if (type !== 'card' && type !== 'list') return;
    setDrag({ type, id: String(active.id), columns, source: board.lists, settling: false });
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!drag || drag.type !== 'card' || !over) return;
    const from = columnOf(drag.columns, active.id);
    const to = columnOf(drag.columns, over.id, over.data.current);
    if (from < 0 || to < 0 || from === to) return;

    const source = drag.columns[from];
    const target = drag.columns[to];
    const card = source?.cards.find((item) => item.id === active.id);
    if (!source || !target || !card) return;

    let index = target.cards.length;
    if (typeOf(over.data.current) === 'card') {
      const overIndex = target.cards.findIndex((item) => item.id === over.id);
      const below =
        active.rect.current.translated !== null &&
        active.rect.current.translated.top > over.rect.top + over.rect.height / 2;
      index = overIndex + (below ? 1 : 0);
    }
    const next = [...drag.columns];
    next[from] = { ...source, cards: source.cards.filter((item) => item.id !== card.id) };
    next[to] = {
      ...target,
      cards: [...target.cards.slice(0, index), card, ...target.cards.slice(index)],
    };
    setDrag({ ...drag, columns: next });
  };

  const cancel = () => setDrag(null);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!drag) return;
    if (!over) {
      setDrag(null);
      return;
    }

    if (drag.type === 'list') {
      const ids = drag.columns.map((column) => column.list.id);
      const from = ids.indexOf(String(active.id));
      const to = ids.indexOf(String(over.id));
      if (from < 0 || to < 0 || from === to) return cancel();
      const order = arrayMove(ids, from, to);
      setDrag({
        ...drag,
        columns: arrayMove(drag.columns, from, to),
        settling: true,
      });
      moveList.mutate(
        { listId: String(active.id), anchor: anchorFor(order, to) },
        { onSettled: () => setDrag(null) },
      );
      return;
    }

    const to = columnOf(drag.columns, active.id);
    const target = drag.columns[to];
    if (!target) return cancel();
    let cards = target.cards;
    const from = cards.findIndex((card) => card.id === active.id);
    const overIndex = cards.findIndex((card) => card.id === over.id);
    if (typeOf(over.data.current) === 'card' && overIndex >= 0) {
      cards = arrayMove(cards, from, overIndex);
    }
    const ids = cards.map((card) => card.id);
    const anchor = anchorFor(ids, ids.indexOf(String(active.id)));

    // Dropped where it was: same list, same neighbors
    const original = columns.find((column) => column.cards.some((card) => card.id === active.id));
    if (original?.list.id === target.list.id) {
      const before = original.cards.map((card) => card.id);
      const same = anchorFor(before, before.indexOf(String(active.id)));
      if (same.after_id === anchor.after_id && same.before_id === anchor.before_id) {
        return cancel();
      }
    }
    const next = drag.columns.map((column) => (column === target ? { ...target, cards } : column));
    setDrag({ ...drag, columns: next, settling: true });
    moveCard.mutate(
      { cardId: String(active.id), listId: target.list.id, anchor },
      { onSettled: () => setDrag(null) },
    );
    if (typeOf(over.data.current) === 'tab') onDropOnTab?.(target.list.id);
  };

  const announcements = useMemo<Announcements>(() => {
    const map = titles(shown);
    const name = (id: UniqueIdentifier | undefined) =>
      (id !== undefined && map.get(id)) || 'the item';
    /** "position 2 of 5 in Review" for cards, "position 2 of 4" for lists */
    const where = (activeId: UniqueIdentifier, overId: UniqueIdentifier) => {
      const listIndex = shown.findIndex((column) => column.list.id === activeId);
      if (listIndex >= 0) {
        const overIndex = shown.findIndex((column) => column.list.id === overId);
        return `position ${(overIndex >= 0 ? overIndex : listIndex) + 1} of ${shown.length}`;
      }
      for (const { list, cards } of shown) {
        if (list.id === overId || `tab:${list.id}` === overId) return `the end of ${list.title}`;
        const index = cards.findIndex((card) => card.id === overId);
        if (index >= 0) return `position ${index + 1} of ${cards.length} in ${list.title}`;
      }
      return 'no drop place';
    };
    return {
      onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
      onDragOver: ({ active, over }) =>
        over
          ? `${name(active.id)} is at ${where(active.id, over.id)}.`
          : `${name(active.id)} is not over a drop place.`,
      onDragEnd: ({ active, over }) =>
        over
          ? `${name(active.id)} was dropped at ${where(active.id, over.id)}.`
          : `${name(active.id)} was dropped.`,
      onDragCancel: ({ active }) => `Moving ${name(active.id)} was cancelled.`,
    };
  }, [shown]);

  return {
    columns: shown,
    active: dragView ? { type: dragView.type, id: dragView.id } : null,
    dndProps: {
      sensors,
      collisionDetection,
      onDragStart,
      onDragOver,
      onDragEnd,
      onDragCancel: () => setDrag(null),
      accessibility: {
        announcements,
        screenReaderInstructions: {
          draggable:
            'Press Enter to open a card. To pick up a card or list, press Space. Use the arrow keys to move it, Space or Enter to drop it, Escape to cancel.',
        },
      },
    },
  };
}
