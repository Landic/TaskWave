import { clsx } from 'clsx';

interface LogoProps {
  className?: string;
  /** Whether to show the name next to the icon */
  withText?: boolean;
  /** Extra classes for the name (e.g. hide it on narrow screens) */
  textClassName?: string;
}

export function Logo({ className, withText = true, textClassName }: LogoProps) {
  return (
    <span className={clsx('inline-flex items-center gap-2 font-semibold', className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-primary-600" />
        <path
          d="M8 13c2-2 4-2 6 0s4 2 6 0 4-2 4-2M8 19c2-2 4-2 6 0s4 2 6 0 4-2 4-2"
          fill="none"
          stroke="#fff"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      {withText && <span className={clsx('text-xl tracking-tight', textClassName)}>TaskWave</span>}
    </span>
  );
}
