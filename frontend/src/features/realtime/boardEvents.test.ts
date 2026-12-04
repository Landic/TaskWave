import { describe, expect, it } from 'vitest';

import {
  applyBoardEvent,
  eventCardId,
  isBoardEvent,
  type BoardEvent,
} from '@/features/realtime/boardEvents';
import type { BoardDetail } from '@/shared/api/types';
import { listOut, makeBoard, makeBoardDetail, makeCard, makeList, nth } from '@/test/fixtures';

function board(): BoardDetail {
  return makeBoardDetail(makeBoard(), {
    lists: [
      makeList({ id: 'l1', title: 'To do', position: 1024 }, [
        { id: 'c1', title: 'One', position: 1024, list_id: 'l1', label_ids: ['lb1'] },
        { id: 'c2', title: 'Two', position: 2048, list_id: 'l1' },
      ]),
      makeList({ id: 'l2', title: 'Done', position: 2048 }, [
        { id: 'c3', title: 'Three', position: 1024, list_id: 'l2' },
      ]),
    ],
    labels: [{ id: 'lb1', board_id: makeBoard().id, name: 'Bug', color: 'red' }],
  });
}

function apply(current: BoardDetail, event: BoardEvent): BoardDetail {
  const result = applyBoardEvent(current, event);
  if (typeof result === 'string') throw new Error(`Expected a board, got ${result}`);
  return result;
}

const titles = (value: BoardDetail, listId: string) =>
  (value.lists.find((list) => list.id === listId)?.cards ?? []).map((card) => card.title);

describe('applyBoardEvent', () => {
  it('adds a created card once, in order, with renumbered neighbours', () => {
    const event: BoardEvent = {
      type: 'card.created',
      data: {
        card: makeCard({ id: 'c9', title: 'New', list_id: 'l1', position: 1500 }),
        renumbered: [{ id: 'c2', position: 1400 }],
      },
    };
    const once = apply(board(), event);
    expect(titles(once, 'l1')).toEqual(['One', 'Two', 'New']);
    expect(apply(once, event)).toEqual(once);
  });

  it('moves a card between lists', () => {
    const moved = apply(board(), {
      type: 'card.moved',
      data: {
        card_id: 'c1',
        from_list_id: 'l1',
        to_list_id: 'l2',
        position: 512,
        renumbered: [],
      },
    });
    expect(titles(moved, 'l1')).toEqual(['Two']);
    expect(titles(moved, 'l2')).toEqual(['One', 'Three']);
    expect(nth(nth(moved.lists, 1).cards, 0).list_id).toBe('l2');
  });

  it('asks for a refetch when it does not know the card or list', () => {
    expect(
      applyBoardEvent(board(), {
        type: 'card.moved',
        data: { card_id: 'nope', from_list_id: 'l1', to_list_id: 'l2', position: 1 },
      }),
    ).toBe('refetch');
    const restored = listOut(makeList({ id: 'l7', title: 'Back' }));
    expect(applyBoardEvent(board(), { type: 'list.updated', data: { list: restored } })).toBe(
      'refetch',
    );
  });

  it('removes archived and deleted cards', () => {
    const archived = apply(board(), {
      type: 'card.updated',
      data: { card: makeCard({ id: 'c1', list_id: 'l1', is_archived: true }) },
    });
    expect(titles(archived, 'l1')).toEqual(['Two']);
    expect(
      applyBoardEvent(archived, {
        type: 'card.updated',
        data: { card: makeCard({ id: 'c1', list_id: 'l1', is_archived: true }) },
      }),
    ).toBe('unchanged');
    const deleted = apply(board(), { type: 'card.deleted', data: { card_id: 'c3' } });
    expect(titles(deleted, 'l2')).toEqual([]);
  });

  it('updates a card in place and puts back a restored one', () => {
    const renamed = apply(board(), {
      type: 'card.updated',
      data: { card: makeCard({ id: 'c2', title: 'Two!', list_id: 'l1', position: 2048 }) },
    });
    expect(titles(renamed, 'l1')).toEqual(['One', 'Two!']);
    const restored = apply(board(), {
      type: 'card.updated',
      data: { card: makeCard({ id: 'c8', title: 'Back', list_id: 'l2', position: 9000 }) },
    });
    expect(titles(restored, 'l2')).toEqual(['Three', 'Back']);
  });

  it('creates, renames, moves and removes lists', () => {
    const doneList = listOut(nth(board().lists, 1));
    let value = apply(board(), {
      type: 'list.created',
      data: { list: { ...doneList, id: 'l3', title: 'Later', position: 4096 } },
    });
    expect(value.lists.map((list) => list.title)).toEqual(['To do', 'Done', 'Later']);
    value = apply(value, {
      type: 'list.updated',
      data: { list: { ...doneList, title: 'Shipped' } },
    });
    expect(nth(value.lists, 1).title).toBe('Shipped');
    expect(nth(value.lists, 1).cards).toHaveLength(1);
    value = apply(value, {
      type: 'list.moved',
      data: { list_id: 'l3', position: 10, renumbered: [] },
    });
    expect(value.lists.map((list) => list.id)).toEqual(['l3', 'l1', 'l2']);
    value = apply(value, { type: 'list.deleted', data: { list_id: 'l1' } });
    value = apply(value, {
      type: 'list.updated',
      data: { list: { ...doneList, is_archived: true } },
    });
    expect(value.lists.map((list) => list.id)).toEqual(['l3']);
  });

  it('keeps labels in step and strips a deleted one from cards', () => {
    let value = apply(board(), {
      type: 'label.updated',
      data: { label: { id: 'lb1', board_id: 'b', name: 'Defect', color: 'red' } },
    });
    expect(value.labels.map((label) => label.name)).toEqual(['Defect']);
    value = apply(value, { type: 'label.deleted', data: { label_id: 'lb1' } });
    expect(value.labels).toEqual([]);
    expect(nth(nth(value.lists, 0).cards, 0).label_ids).toEqual([]);
  });

  it('applies board settings', () => {
    const value = apply(board(), {
      type: 'board.updated',
      data: {
        board: {
          id: board().id,
          title: 'Renamed',
          description: '',
          background: 'gradient:ocean',
          is_public: true,
          is_archived: false,
        },
      },
    });
    expect(value.title).toBe('Renamed');
    expect(value.is_public).toBe(true);
    expect(value.lists).toEqual(board().lists);
  });
});

describe('event helpers', () => {
  it('recognises board events', () => {
    expect(isBoardEvent({ type: 'card.moved' })).toBe(true);
    expect(isBoardEvent({ type: 'comment.created' })).toBe(false);
  });

  it('finds the card an event is about', () => {
    expect(eventCardId('card.updated', { card: { id: 'c1' } })).toBe('c1');
    expect(eventCardId('card.moved', { card_id: 'c2' })).toBe('c2');
    expect(eventCardId('comment.created', { comment: { card_id: 'c3' } })).toBe('c3');
    expect(eventCardId('attachment.created', { attachment: { card_id: 'c4' } })).toBe('c4');
    expect(eventCardId('checklist.updated', { card_id: 'c5', checklists: [] })).toBe('c5');
    expect(eventCardId('list.created', { list: { id: 'l1' } })).toBeNull();
    expect(eventCardId('card.updated', null)).toBeNull();
  });
});
