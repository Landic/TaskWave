import { clsx } from 'clsx';
import { AlignLeft, Calendar } from 'lucide-react';
import { memo } from 'react';

import { dueLabel, dueState } from '@/features/board/due';
import { isTemp } from '@/features/board/api';
import type { CardPreview, Priority } from '@/shared/api/types';
import type { BadgeTone } from '@/shared/ui/Badge';
import { Badge } from '@/shared/ui/Badge';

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

/** A card on the board (mockup page 3). Memoized: boards can hold hundreds of cards. */
export const CardTile = memo(function CardTile({ card, now }: CardTileProps) {
  const due = card.due_date ? dueState(card.due_date, now) : null;
  const pending = isTemp(card.id);
  return (
    <article
      aria-label={card.title}
      aria-busy={pending || undefined}
      className={clsx(
        'overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-ink-700 dark:bg-ink-800',
        pending && 'opacity-60',
      )}
    >
      {card.cover_color && (
        <div aria-hidden="true" className="h-8" style={{ backgroundColor: card.cover_color }} />
      )}
      <div className="flex flex-col gap-2 p-3">
        {card.priority && (
          <div className="flex flex-wrap gap-1">
            <Badge tone={PRIORITY[card.priority].tone}>
              <span className="sr-only">Priority: </span>
              {PRIORITY[card.priority].label}
            </Badge>
          </div>
        )}
        <h3 className="text-sm leading-snug font-medium break-words">{card.title}</h3>
        {(card.due_date || card.has_description) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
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
              <AlignLeft
                className="size-3.5 text-slate-500 dark:text-slate-400"
                aria-label="Has a description"
                role="img"
              />
            )}
          </div>
        )}
      </div>
    </article>
  );
});
