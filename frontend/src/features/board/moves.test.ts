import { describe, expect, it } from 'vitest';

import { anchorFor, anchorIndex, moveCard, moveList } from '@/features/board/moves';
import { makeBoard, makeBoardDetail, makeList } from '@/test/fixtures';

const items = (...ids: string[]) => ids.map((id, index) => ({ id, position: (index + 1) * 1024 }));

describe('anchorFor', () => {
  it('names the previous item, or the next one at the start', () => {
    expect(anchorFor(['a', 'b', 'c'], 1)).toEqual({ after_id: 'a', before_id: null });
    expect(anchorFor(['a', 'b', 'c'], 0)).toEqual({ after_id: null, before_id: 'b' });
    expect(anchorFor(['a', 'b', 'c'], 2)).toEqual({ after_id: 'b', before_id: null });
  });

  it('means "the end" in an empty list', () => {
    expect(anchorFor(['a'], 0)).toEqual({ after_id: null, before_id: null });
  });

  it('skips items the server does not know yet', () => {
    expect(anchorFor(['a', 'temp-1', 'b'], 2)).toEqual({ after_id: 'a', before_id: null });
    expect(anchorFor(['b', 'temp-1', 'c'], 0)).toEqual({ after_id: null, before_id: 'c' });
  });
});

describe('anchorIndex', () => {
  const list = items('a', 'b', 'c');
  it('follows the server rules: after wins, then before, else the end', () => {
    expect(anchorIndex(list, { after_id: 'a', before_id: 'a' })).toBe(1);
    expect(anchorIndex(list, { after_id: null, before_id: 'a' })).toBe(0);
    expect(anchorIndex(list, { after_id: null, before_id: null })).toBe(3);
    expect(anchorIndex(list, { after_id: 'missing', before_id: null })).toBe(3);
  });
});

describe('moveCard and moveList', () => {
  const board = makeBoardDetail(makeBoard(), {
    lists: [
      makeList({ id: 'l1', title: 'To do' }, [{ title: 'A' }, { title: 'B' }, { title: 'C' }]),
      makeList({ id: 'l2', title: 'Done', position: 2048 }, [{ title: 'D' }]),
    ],
  });

  it('moves a card inside its list with a position between the neighbors', () => {
    const next = moveCard(board, 'l1-c3', 'l1', { after_id: null, before_id: 'l1-c1' });
    const cards = next.lists[0]?.cards ?? [];
    expect(cards.map((card) => card.title)).toEqual(['C', 'A', 'B']);
    expect(cards[0]?.position).toBe(512);
  });

  it('moves a card to another list', () => {
    const next = moveCard(board, 'l1-c1', 'l2', { after_id: 'l2-c1', before_id: null });
    expect(next.lists[0]?.cards.map((card) => card.title)).toEqual(['B', 'C']);
    const moved = next.lists[1]?.cards;
    expect(moved?.map((card) => card.title)).toEqual(['D', 'A']);
    expect(moved?.[1]).toMatchObject({ list_id: 'l2', position: 2048 });
  });

  it('keeps the board when the card or list is unknown', () => {
    expect(moveCard(board, 'nope', 'l2', { after_id: null, before_id: null })).toBe(board);
    expect(moveCard(board, 'l1-c1', 'nope', { after_id: null, before_id: null })).toBe(board);
  });

  it('moves a list', () => {
    const next = moveList(board, 'l2', { after_id: null, before_id: 'l1' });
    expect(next.lists.map((list) => list.title)).toEqual(['Done', 'To do']);
    expect(next.lists[0]?.position).toBe(512);
  });
});
