import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useEffect } from 'react';

import { TOAST_DURATION_MS, useToastStore, type ToastItem } from '@/shared/ui/toast';

const DOT: Record<ToastItem['tone'], string> = {
  info: 'bg-primary-400',
  success: 'bg-emerald-400',
  error: 'bg-red-400',
};

function Toast({ item }: { item: ToastItem }) {
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(item.id), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [dismiss, item.id]);

  return (
    <li
      role={item.tone === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto flex w-full animate-toast-in items-start gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg sm:w-96 dark:bg-ink-700"
    >
      <span
        className={clsx('mt-1.5 size-2 shrink-0 rounded-full', DOT[item.tone])}
        aria-hidden="true"
      />
      <p className="flex-1">{item.message}</p>
      <button
        type="button"
        onClick={() => dismiss(item.id)}
        aria-label="Dismiss notification"
        className="-mt-0.5 -mr-1 rounded p-0.5 text-slate-400 hover:text-white"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Toast stack in the bottom-right corner (bottom-center on phones). */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  return (
    <ol
      aria-label="Status messages"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end"
    >
      {toasts.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </ol>
  );
}
