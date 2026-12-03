import { describe, expect, it } from 'vitest';

import { dueLabel, dueState, isDueThisWeek } from '@/features/board/due';
import {
  EMPTY_FILTERS,
  filtersFromParams,
  filtersToParams,
  hasActiveFilters,
  matchesFilters,
  type FilterableCard,
} from '@/features/board/filters';

// Wednesday, 2 Dec 2026, 10:00 local time
const now = new Date(2026, 11, 2, 10, 0);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();

const card = (overrides: Partial<FilterableCard> = {}): FilterableCard => ({
  due_date: null,
  priority: null,
  ...overrides,
});

describe('due helpers', () => {
  it('classifies due dates relative to now', () => {
    expect(dueState(at(2, 9), now)).toBe('overdue');
    expect(dueState(at(1), now)).toBe('overdue');
    expect(dueState(at(2, 18), now)).toBe('today');
    expect(dueState(at(3, 1), now)).toBe('tomorrow');
    expect(dueState(at(9), now)).toBe('later');
  });

  it('labels due dates', () => {
    expect(dueLabel(at(1), now)).toBe('Overdue');
    expect(dueLabel(at(2, 23), now)).toBe('Today');
    expect(dueLabel(at(3), now)).toBe('Tomorrow');
    expect(dueLabel(at(12), now)).toBe('Dec 12');
  });

  it('treats the next seven days as this week', () => {
    expect(isDueThisWeek(at(2, 9), now)).toBe(false);
    expect(isDueThisWeek(at(2, 11), now)).toBe(true);
    expect(isDueThisWeek(at(8, 23), now)).toBe(true);
    expect(isDueThisWeek(at(9, 0), now)).toBe(false);
  });
});

describe('board filters', () => {
  it('passes every card when no filter is set', () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(matchesFilters(card(), EMPTY_FILTERS, { now })).toBe(true);
  });

  it('combines values of one filter with OR', () => {
    const filters = { ...EMPTY_FILTERS, due: ['overdue' as const, 'none' as const] };
    expect(matchesFilters(card(), filters, { now })).toBe(true);
    expect(matchesFilters(card({ due_date: at(1) }), filters, { now })).toBe(true);
    expect(matchesFilters(card({ due_date: at(5) }), filters, { now })).toBe(false);
  });

  it('combines different filters with AND', () => {
    const filters = { ...EMPTY_FILTERS, due: ['today' as const], priority: ['high' as const] };
    expect(matchesFilters(card({ due_date: at(2, 15), priority: 'high' }), filters, { now })).toBe(
      true,
    );
    expect(matchesFilters(card({ due_date: at(2, 15), priority: 'low' }), filters, { now })).toBe(
      false,
    );
    expect(matchesFilters(card({ priority: 'high' }), filters, { now })).toBe(false);
  });

  it('filters by labels and the current assignee', () => {
    const labelled = card({ label_ids: ['bug'], member_ids: ['me'] });
    expect(matchesFilters(labelled, { ...EMPTY_FILTERS, labels: ['bug', 'ui'] })).toBe(true);
    expect(matchesFilters(labelled, { ...EMPTY_FILTERS, labels: ['ui'] })).toBe(false);
    const mine = { ...EMPTY_FILTERS, assignedToMe: true };
    expect(matchesFilters(labelled, mine, { userId: 'me' })).toBe(true);
    expect(matchesFilters(labelled, mine, { userId: 'other' })).toBe(false);
    expect(matchesFilters(labelled, mine)).toBe(false);
  });

  it('round-trips through URL parameters and drops unknown values', () => {
    const params = new URLSearchParams('q=keep&due=overdue,soon,overdue&priority=high,urgent');
    const filters = filtersFromParams(params);
    expect(filters).toEqual({ ...EMPTY_FILTERS, due: ['overdue'], priority: ['high'] });

    const next = filtersToParams({ ...filters, assignedToMe: true, labels: ['a', 'b'] }, params);
    expect(next.get('q')).toBe('keep');
    expect(next.get('due')).toBe('overdue');
    expect(next.get('assignee')).toBe('me');
    expect(next.get('labels')).toBe('a,b');
    expect(filtersToParams(EMPTY_FILTERS, next).toString()).toBe('q=keep');
  });
});
