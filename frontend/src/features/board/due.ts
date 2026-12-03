/** Due date states shown on cards and used by the "Due" filter. */
export type DueState = 'overdue' | 'today' | 'tomorrow' | 'later';

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function dueState(due: string, now: Date = new Date()): DueState {
  const date = new Date(due);
  if (date.getTime() < now.getTime()) return 'overdue';
  const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return 'later';
}

/** Due within the next seven days (not overdue). */
export function isDueThisWeek(due: string, now: Date = new Date()): boolean {
  const time = new Date(due).getTime();
  return time >= now.getTime() && time < startOfDay(now) + 7 * DAY;
}

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

export function dueLabel(due: string, now: Date = new Date()): string {
  const state = dueState(due, now);
  if (state === 'overdue') return 'Overdue';
  if (state === 'today') return 'Today';
  if (state === 'tomorrow') return 'Tomorrow';
  return shortDate.format(new Date(due));
}
