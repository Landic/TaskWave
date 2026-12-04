import { clsx } from 'clsx';
import { AlignLeft, Calendar, CheckSquare, MessageSquare, Paperclip } from 'lucide-react';
import { memo } from 'react';

import { dueLabel, dueState } from '@/features/board/due';
import { isTemp } from '@/features/board/api';
import { useBoardLookup } from '@/features/board/boardLookup';
import type { CardPreview, Priority } from '@/shared/api/types';
import type { BadgeTone } from '@/shared/ui/Badge';
import { Avatar } from '@/shared/ui/Avatar';
import { Badge, LabelChip } from '@/shared/ui/Badge';

const PRIORITY: Record<Priority, { label: string; tone: BadgeTone }> = {
  critical: { label: 'Critical', tone: 'danger' },
  high: { label: 'High', tone: 'warning' },
  medium: { label: 'Medium', tone: 'primary' },
  low: { label: 'Low', tone: 'neutral' },
};

const DUE_CLASS = {
  overdue: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
  today: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  tomorrow: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  later: 'text-slate-500 dark:text-slate-400',
} as const;

interface CardTileProps {
  card: CardPreview;
  now: Date;
}

const MAX_AVATARS = 3;

/** A card on the board (mockup page 3). Memoized: boards can hold hundreds of cards. */
export const CardTile = memo(function CardTile({ card, now }: CardTileProps) {
  const lookup = useBoardLookup();
  const due = card.due_date ? dueState(card.due_date, now) : null;
  const pending = isTemp(card.id);
  const labels = card.label_ids.flatMap((id) => lookup?.labels.get(id) ?? []);
  const members = card.member_ids.flatMap((id) => lookup?.people.get(id) ?? []);
  const checklistDone = card.checklist_total > 0 && card.checklist_done === card.checklist_total;
  const hasMeta =
    Boolean(card.due_date) ||
    card.has_description ||
    card.checklist_total > 0 ||
    card.comments_count > 0 ||
    card.attachments_count > 0 ||
    members.length > 0;

  return (
    <article
      aria-label={card.title}
      aria-busy={pending || undefined}
      className={clsx(
        'overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-ink-700 dark:bg-ink-800',
        pending && 'opacity-60',
      )}
    >
      {card.cover_url ? (
        <img
          src={card.cover_url}
          alt=""
          loading="lazy"
          className="h-32 w-full bg-slate-100 object-cover dark:bg-ink-700"
        />
      ) : (
        card.cover_color && (
          <div aria-hidden="true" className="h-8" style={{ backgroundColor: card.cover_color }} />
        )
      )}
      <div className="flex flex-col gap-2 p-3">
        {(labels.length > 0 || card.priority) && (
          <ul aria-label="Labels" className="flex flex-wrap gap-1">
            {labels.map((label) => (
              <li key={label.id} className="flex max-w-full">
                {label.name ? (
                  <LabelChip color={label.color} name={label.name} className="text-[11px]" />
                ) : (
                  <LabelChip color={label.color} name="" className="h-4 w-10">
                    <span className="sr-only">{label.color} label</span>
                  </LabelChip>
                )}
              </li>
            ))}
            {card.priority && (
              <li>
                <Badge tone={PRIORITY[card.priority].tone}>
                  <span className="sr-only">Priority: </span>
                  {PRIORITY[card.priority].label}
                </Badge>
              </li>
            )}
          </ul>
        )}
        <h3 className="text-sm leading-snug font-medium break-words">{card.title}</h3>
        {hasMeta && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
            {card.due_date && due && (
              <span
                className={clsx(
                  'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium',
                  DUE_CLASS[due],
                )}
                title={new Date(card.due_date).toLocaleString()}
              >
                <Calendar className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Due: </span>
                {dueLabel(card.due_date, now)}
              </span>
            )}
            {card.has_description && (
              <AlignLeft className="size-3.5" aria-label="Has a description" role="img" />
            )}
            {card.checklist_total > 0 && (
              <span
                className={clsx(
                  'inline-flex items-center gap-1 rounded-md font-medium',
                  checklistDone &&
                    'bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
                )}
              >
                <CheckSquare className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Checklist: </span>
                {card.checklist_done}/{card.checklist_total}
              </span>
            )}
            {card.comments_count > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Comments: </span>
                {card.comments_count}
              </span>
            )}
            {card.attachments_count > 0 && (
              <span className="inline-flex items-center gap-1">
                <Paperclip className="size-3.5" aria-hidden="true" />
                <span className="sr-only">Attachments: </span>
                {card.attachments_count}
              </span>
            )}
            {members.length > 0 && (
              <span
                className="ml-auto flex -space-x-1.5"
                aria-label={`Assignees: ${members.map((m) => m.name).join(', ')}`}
                role="img"
              >
                {members.slice(0, MAX_AVATARS).map((member) => (
                  <Avatar
                    key={member.id}
                    user={member}
                    size="xs"
                    decorative
                    className="ring-2 ring-white dark:ring-ink-800"
                  />
                ))}
                {members.length > MAX_AVATARS && (
                  <span
                    aria-hidden="true"
                    className="inline-flex size-6 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700 ring-2 ring-white dark:bg-ink-600 dark:text-slate-200 dark:ring-ink-800"
                  >
                    +{members.length - MAX_AVATARS}
                  </span>
                )}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
});
