import type { ActivityItem } from '@/shared/api/types';

type Payload = Record<string, unknown>;

function str(payload: Payload, key: string): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

const FIELD_NAMES: Record<string, string> = {
  title: 'the title',
  description: 'the description',
  due_date: 'the due date',
  priority: 'the priority',
  cover_color: 'the cover',
  cover: 'the cover',
};

function changedFields(payload: Payload): string {
  const changes = payload.changes;
  if (!changes || typeof changes !== 'object') return 'the card';
  const names = Object.keys(changes)
    .map((key) => FIELD_NAMES[key])
    .filter((name): name is string => Boolean(name));
  const unique = [...new Set(names)];
  if (unique.length === 0) return 'the card';
  if (unique.length === 1) return unique[0] ?? 'the card';
  return `${unique.slice(0, -1).join(', ')} and ${unique.at(-1) ?? ''}`;
}

/** Human-readable text of a history entry, without the actor ("added label Frontend"). */
export function activityText(item: Pick<ActivityItem, 'action' | 'payload'>): string {
  const p = item.payload as Payload;
  switch (item.action) {
    case 'card.created':
      return `created this card in ${str(p, 'list')}`;
    case 'card.updated':
      return `changed ${changedFields(p)}`;
    case 'card.archived':
      return 'archived this card';
    case 'card.restored':
      return 'restored this card';
    case 'card.moved':
      return `moved this card from ${str(p, 'from')} to ${str(p, 'to')}`;
    case 'card.label_added':
      return `added label ${str(p, 'label') || 'without a name'}`;
    case 'card.label_removed':
      return `removed label ${str(p, 'label') || 'without a name'}`;
    case 'card.member_added':
      return `assigned ${str(p, 'member')}`;
    case 'card.member_removed':
      return `unassigned ${str(p, 'member')}`;
    case 'checklist.created':
      return `added checklist ${str(p, 'checklist')}`;
    case 'checklist.deleted':
      return `deleted checklist ${str(p, 'checklist')}`;
    case 'checklist.item_completed':
      return `completed ${str(p, 'item')}`;
    case 'checklist.item_uncompleted':
      return `marked ${str(p, 'item')} incomplete`;
    case 'comment.added':
      return `commented: ${str(p, 'excerpt')}`;
    case 'attachment.added':
      return `attached ${str(p, 'filename')}`;
    case 'attachment.deleted':
      return `deleted attachment ${str(p, 'filename')}`;
    default:
      return item.action.replace(/[._]/g, ' ');
  }
}
