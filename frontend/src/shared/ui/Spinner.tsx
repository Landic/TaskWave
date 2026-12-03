import { clsx } from 'clsx';

interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  /** Text for screen readers; null when the parent already announces the state */
  label?: string | null;
  className?: string;
}

const SIZES = { sm: 'size-4', md: 'size-6', lg: 'size-10' } as const;

export function Spinner({ size = 'md', label = 'Loading…', className }: SpinnerProps) {
  return (
    <span role={label ? 'status' : undefined} className={clsx('inline-flex', className)}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={clsx('animate-spin', SIZES[size])}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** Centered spinner for full-page loading (e.g. session restore). */
export function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center text-primary-600 dark:text-primary-300">
      <Spinner size="lg" />
    </div>
  );
}
