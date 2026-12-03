import { clsx } from 'clsx';

interface SkeletonProps {
  className?: string;
}

/** Content placeholder while data loads; size it with className. */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={clsx('block animate-pulse rounded-md bg-slate-200 dark:bg-ink-700', className)}
    />
  );
}
