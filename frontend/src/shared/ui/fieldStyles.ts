import { clsx } from 'clsx';

/** Shared look of text-like form controls. */
export const controlClass = (invalid: boolean) =>
  clsx(
    'w-full rounded-lg border bg-white px-3.5 text-base text-slate-900 shadow-xs transition-colors placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 disabled:cursor-not-allowed disabled:bg-slate-100 sm:text-sm dark:bg-ink-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-ink-900',
    invalid
      ? 'border-red-500 focus:outline-red-500 dark:border-red-400'
      : 'border-slate-300 focus:border-primary-500 focus:outline-primary-500 dark:border-ink-600',
  );
