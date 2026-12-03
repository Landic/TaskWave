import { isDueThisWeek } from '@/features/board/due';
import type { CardPreview, Priority } from '@/shared/api/types';

export type DueFilter = 'overdue' | 'today' | 'week' | 'none';

export interface BoardFilters {
  labels: string[];
  /** Assignee filter: only "me" for now */
  assignedToMe: boolean;
  due: DueFilter[];
  priority: Priority[];
}

export const EMPTY_FILTERS: BoardFilters = {
  labels: [],
  assignedToMe: false,
  due: [],
  priority: [],
};

export const DUE_FILTERS: { value: DueFilter; label: string }[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Due today' },
  { value: 'week', label: 'Due this week' },
  { value: 'none', label: 'No due date' },
];

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

/** Card fields the filters read; labels and assignees arrive with card details (T10). */
export type FilterableCard = Pick<CardPreview, 'due_date' | 'priority'> & {
  label_ids?: string[];
  member_ids?: string[];
};

export function hasActiveFilters(filters: BoardFilters): boolean {
  return (
    filters.labels.length > 0 ||
    filters.assignedToMe ||
    filters.due.length > 0 ||
    filters.priority.length > 0
  );
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function matchesDue(card: FilterableCard, due: DueFilter[], now: Date): boolean {
  return due.some((option) => {
    if (option === 'none') return card.due_date === null;
    if (card.due_date === null) return false;
    const date = new Date(card.due_date);
    if (option === 'overdue') return date.getTime() < now.getTime();
    if (option === 'today') return sameLocalDay(date, now);
    return isDueThisWeek(card.due_date, now);
  });
}

/** AND between filter types, OR within a type (FR-SRC-02). */
export function matchesFilters(
  card: FilterableCard,
  filters: BoardFilters,
  { now = new Date(), userId }: { now?: Date; userId?: string } = {},
): boolean {
  if (filters.labels.length > 0 && !filters.labels.some((id) => card.label_ids?.includes(id))) {
    return false;
  }
  if (filters.assignedToMe && (!userId || !card.member_ids?.includes(userId))) return false;
  if (filters.due.length > 0 && !matchesDue(card, filters.due, now)) return false;
  if (
    filters.priority.length > 0 &&
    (!card.priority || !filters.priority.includes(card.priority))
  ) {
    return false;
  }
  return true;
}

// --- URL state: ?labels=a,b&assignee=me&due=overdue,today&priority=high -------------------------

const DUE_VALUES = new Set<string>(DUE_FILTERS.map((option) => option.value));
const PRIORITY_VALUES = new Set<string>(PRIORITIES.map((option) => option.value));

function readList(params: URLSearchParams, key: string): string[] {
  const value = params.get(key);
  return value ? [...new Set(value.split(',').filter(Boolean))] : [];
}

export function filtersFromParams(params: URLSearchParams): BoardFilters {
  return {
    labels: readList(params, 'labels'),
    assignedToMe: params.get('assignee') === 'me',
    due: readList(params, 'due').filter((value): value is DueFilter => DUE_VALUES.has(value)),
    priority: readList(params, 'priority').filter((value): value is Priority =>
      PRIORITY_VALUES.has(value),
    ),
  };
}

/** Writes the filters into a copy of `params`, keeping unrelated parameters. */
export function filtersToParams(filters: BoardFilters, params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  const set = (key: string, values: string[]) => {
    if (values.length > 0) next.set(key, values.join(','));
    else next.delete(key);
  };
  set('labels', filters.labels);
  set('due', filters.due);
  set('priority', filters.priority);
  if (filters.assignedToMe) next.set('assignee', 'me');
  else next.delete('assignee');
  return next;
}
