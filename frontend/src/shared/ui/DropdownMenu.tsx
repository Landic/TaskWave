import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';

import { useOutsideClick } from '@/shared/lib/focus';

export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      icon?: ReactNode;
      onSelect: () => void;
      disabled?: boolean;
      danger?: boolean;
      hint?: string;
    }
  | { kind: 'radio'; label: string; icon?: ReactNode; checked: boolean; onSelect: () => void }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string };

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  'aria-expanded': boolean;
  'aria-haspopup': 'menu';
  'aria-controls': string | undefined;
}

interface DropdownMenuProps {
  /** Accessible name of the menu */
  label: string;
  trigger: (props: MenuTriggerProps) => ReactNode;
  items: MenuEntry[];
  /** Non-interactive content above the items (e.g. the signed-in user) */
  header?: ReactNode;
  align?: 'start' | 'end';
  className?: string;
}

/** Menu button (WAI-ARIA menu pattern): arrows, Home/End, Esc, Tab closes. */
export function DropdownMenu({
  label,
  trigger,
  items,
  header,
  align = 'end',
  className,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  /** Index (in items) of the focused menu item */
  const [focusIndex, setFocusIndex] = useState(0);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const actionable = items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.kind !== 'separator' &&
        item.kind !== 'heading' &&
        !('disabled' in item && item.disabled),
    )
    .map(({ index }) => index);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);
  const closeOnOutside = useCallback(() => close(false), [close]);
  useOutsideClick([triggerRef, menuRef], open, closeOnOutside);

  useEffect(() => {
    if (!open) return;
    // With no enabled items the menu itself takes focus so Esc still works
    (
      itemRefs.current[focusIndex] ?? menuRef.current?.querySelector<HTMLElement>('[role="menu"]')
    )?.focus();
  }, [open, focusIndex]);

  /** position is an index in the list of actionable items; negative counts from the end */
  const openAt = (position: number) => {
    setFocusIndex(actionable.at(position) ?? -1);
    setOpen(true);
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openAt(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(-1);
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const count = actionable.length;
    const position = actionable.indexOf(focusIndex);
    const moves: Record<string, number> = {
      ArrowDown: (position + 1) % count,
      ArrowUp: (position - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const move = moves[event.key];
    if (move !== undefined) {
      event.preventDefault();
      const target = actionable[move];
      if (target !== undefined) setFocusIndex(target);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  const select = (onSelect: () => void) => {
    close(true);
    onSelect();
  };

  return (
    <div className="relative">
      {trigger({
        ref: triggerRef,
        onClick: () => (open ? close(false) : openAt(0)),
        onKeyDown: onTriggerKeyDown,
        'aria-expanded': open,
        'aria-haspopup': 'menu',
        'aria-controls': open ? menuId : undefined,
      })}
      {open && (
        <div
          ref={menuRef}
          className={clsx(
            'absolute top-full z-40 mt-2 min-w-56 animate-fade-in rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg dark:border-ink-700 dark:bg-ink-900',
            align === 'end' ? 'right-0' : 'left-0',
            className,
          )}
        >
          {header}
          <div
            id={menuId}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            className="outline-none"
          >
            {items.map((item, index) => {
              if (item.kind === 'separator') {
                return (
                  <div
                    key={`sep-${index}`}
                    role="separator"
                    className="my-1.5 border-t border-slate-200 dark:border-ink-700"
                  />
                );
              }
              if (item.kind === 'heading') {
                return (
                  <div
                    key={`heading-${item.label}`}
                    role="presentation"
                    className="px-3.5 pt-2 pb-1 text-xs font-semibold text-slate-500 uppercase dark:text-slate-400"
                  >
                    {item.label}
                  </div>
                );
              }
              const isRadio = item.kind === 'radio';
              const disabled = !isRadio && item.disabled;
              return (
                <button
                  key={`${item.kind ?? 'item'}-${item.label}`}
                  ref={(node) => {
                    itemRefs.current[index] = node;
                  }}
                  type="button"
                  role={isRadio ? 'menuitemradio' : 'menuitem'}
                  aria-checked={isRadio ? item.checked : undefined}
                  aria-disabled={disabled || undefined}
                  tabIndex={-1}
                  onClick={() => !disabled && select(item.onSelect)}
                  className={clsx(
                    'flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm outline-none',
                    disabled
                      ? 'cursor-not-allowed text-slate-400 dark:text-slate-500'
                      : 'hover:bg-slate-100 focus:bg-slate-100 dark:hover:bg-ink-700 dark:focus:bg-ink-700',
                    !isRadio && item.danger && 'text-red-600 dark:text-red-400',
                  )}
                >
                  {item.icon && (
                    <span className="flex size-4 items-center justify-center" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="flex-1">{item.label}</span>
                  {!isRadio && item.hint && (
                    <span className="text-xs text-slate-400 dark:text-slate-500">{item.hint}</span>
                  )}
                  {isRadio && item.checked && (
                    <Check
                      className="size-4 text-primary-600 dark:text-primary-300"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
