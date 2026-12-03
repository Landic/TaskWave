import { clsx } from 'clsx';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';

import { useOutsideClick } from '@/shared/lib/focus';

export interface PopoverTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  'aria-expanded': boolean;
  'aria-haspopup': 'dialog';
  'aria-controls': string;
}

interface PopoverProps {
  /** Accessible name of the panel */
  label: string;
  trigger: (props: PopoverTriggerProps) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  className?: string;
}

/** Non-modal panel anchored to a trigger (notifications, filters). Esc and outside click close it. */
export function Popover({ label, trigger, children, align = 'end', className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);
  useOutsideClick([triggerRef, panelRef], open, close);

  // Esc closes the panel wherever focus is (on the trigger or inside the panel)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focusInside =
        panelRef.current?.contains(document.activeElement) ||
        triggerRef.current === document.activeElement;
      setOpen(false);
      if (focusInside) triggerRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="relative">
      {trigger({
        ref: triggerRef,
        onClick: () => setOpen((value) => !value),
        'aria-expanded': open,
        'aria-haspopup': 'dialog',
        'aria-controls': panelId,
      })}
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          className={clsx(
            'absolute top-full z-40 mt-2 animate-fade-in rounded-xl border border-slate-200 bg-white shadow-lg dark:border-ink-700 dark:bg-ink-900',
            align === 'end' ? 'right-0' : 'left-0',
            className,
          )}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}
