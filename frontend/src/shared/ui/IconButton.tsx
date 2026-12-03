import { clsx } from 'clsx';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name — icon-only buttons must have one */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary';
  size?: 'sm' | 'md';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', size = 'md', className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300',
        size === 'sm' ? 'size-8' : 'size-10',
        variant === 'ghost'
          ? 'hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-ink-700 dark:hover:text-white'
          : 'border border-slate-300 bg-white hover:bg-slate-50 dark:border-ink-600 dark:bg-ink-800 dark:hover:bg-ink-700',
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
});
