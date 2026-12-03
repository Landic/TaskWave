import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useDialogBehavior } from '@/shared/lib/focus';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}

/** Left slide-out panel (sidebar on small screens). */
export function Drawer({ open, ...props }: DrawerProps) {
  if (!open) return null;
  return createPortal(<DrawerPanel open {...props} />, document.body);
}

function DrawerPanel({ open, onClose, label, children }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onKeyDown = useDialogBehavior(panelRef, { open, onClose });

  return (
    <div
      className="fixed inset-0 z-50 animate-fade-in bg-slate-950/50"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {/* Keyboard handling on the dialog itself is the WAI-ARIA dialog pattern (Esc, Tab trap) */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex h-full w-72 max-w-[85vw] animate-slide-in-left flex-col bg-white shadow-xl outline-none dark:bg-ink-900"
      >
        <div className="flex justify-end p-2">
          <button
            type="button"
            data-dialog-close="true"
            aria-label="Close menu"
            onClick={onClose}
            className="inline-flex size-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-ink-700"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
