import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-200 text-slate-700 dark:bg-ink-700 dark:text-slate-300',
  primary: 'bg-primary-100 text-primary-800 dark:bg-primary-900/60 dark:text-primary-200',
  success: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  warning: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  danger: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
};

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Card label colors (the label palette is fixed so chips stay readable in both themes). */
export type LabelColor = 'blue' | 'green' | 'orange' | 'red' | 'violet' | 'pink' | 'teal' | 'slate';

const LABEL_COLORS: Record<LabelColor, string> = {
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  orange: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  red: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
  violet: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-300',
  pink: 'bg-pink-100 text-pink-800 dark:bg-pink-900/50 dark:text-pink-300',
  teal: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300',
  slate: 'bg-slate-200 text-slate-700 dark:bg-ink-700 dark:text-slate-300',
};

interface LabelChipProps {
  color: LabelColor;
  name: string;
  className?: string;
  /** Extra content, e.g. a screen reader name of an unnamed label */
  children?: ReactNode;
}

export function LabelChip({ color, name, className, children }: LabelChipProps) {
  return (
    <span
      className={clsx(
        'inline-flex max-w-full items-center truncate rounded-md px-2 py-0.5 text-xs font-medium',
        LABEL_COLORS[color],
        className,
      )}
    >
      {name}
      {children}
    </span>
  );
}
