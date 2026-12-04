import type { Notification } from '@/shared/api/types';

export interface NotificationView {
  /** Who did it (bold), then what happened */
  actor: string | null;
  text: string;
  /** The card or board name, shown under the text */
  context: string | null;
  /** Extra line: a comment excerpt */
  quote: string | null;
  link: string | null;
}

function str(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value ? value : null;
}

function dueText(due: string | null, now: Date): string {
  if (!due) return 'is due soon';
  const hours = Math.round((new Date(due).getTime() - now.getTime()) / 3_600_000);
  if (hours <= 0) return 'is due now';
  if (hours < 24) return `is due in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return 'is due tomorrow';
}

/** Text and link of a notification (types come from backend `notification_service.notify`). */
export function describeNotification(item: Notification, now: Date = new Date()): NotificationView {
  const payload = item.payload;
  const actor = item.actor?.name ?? null;
  const boardId = str(payload, 'board_id');
  const cardId = str(payload, 'card_id');
  const workspaceId = str(payload, 'workspace_id');
  const cardTitle = str(payload, 'card_title');
  const boardTitle = str(payload, 'board_title');
  const workspaceName = str(payload, 'workspace_name');
  const cardLink = boardId && cardId ? `/boards/${boardId}/cards/${cardId}` : null;
  const boardLink = boardId ? `/boards/${boardId}` : null;
  const workspaceLink = workspaceId ? `/workspaces/${workspaceId}` : null;
  const onBoard = (title: string | null) =>
    title && boardTitle ? `${title} · ${boardTitle}` : (title ?? boardTitle);
  const base = { actor, quote: null };

  switch (item.type) {
    case 'card.assigned':
      return {
        ...base,
        text: 'assigned you to a card',
        context: onBoard(cardTitle),
        link: cardLink,
      };
    case 'comment.mentioned':
      return {
        ...base,
        text: 'mentioned you in a comment',
        context: onBoard(cardTitle),
        quote: str(payload, 'excerpt'),
        link: cardLink,
      };
    case 'card.due_soon':
      return {
        actor: null,
        quote: null,
        text: `“${cardTitle ?? 'A card'}” ${dueText(str(payload, 'due_date'), now)}`,
        context: boardTitle,
        link: cardLink,
      };
    case 'board.added':
      return { ...base, text: 'added you to a board', context: boardTitle, link: boardLink };
    case 'workspace.added':
      return {
        ...base,
        text: 'added you to a workspace',
        context: workspaceName,
        link: workspaceLink,
      };
    case 'workspace.joined':
      return {
        ...base,
        text: 'joined your workspace',
        context: workspaceName,
        link: workspaceLink,
      };
    default:
      return {
        ...base,
        text: 'sent you a notification',
        context: null,
        link: cardLink ?? boardLink,
      };
  }
}
