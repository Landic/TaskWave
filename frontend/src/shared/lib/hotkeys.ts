import { useEffect, useRef } from 'react';

/** Fields where a key types text instead of triggering a shortcut. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.getAttribute('role') === 'combobox'
  );
}

/** A modal window is open: page shortcuts would act behind it. */
function modalOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

/**
 * A one-key page shortcut ("/", "n", "?"). It does nothing while the user types, with
 * Ctrl/Cmd/Alt held, or while a modal window is open.
 */
export function useHotkey(key: string, handler: (event: KeyboardEvent) => void, enabled = true) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== key || event.defaultPrevented || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target) || modalOpen()) return;
      event.preventDefault();
      handlerRef.current(event);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [key, enabled]);
}

export const SHORTCUTS: { keys: string; description: string }[] = [
  { keys: '/', description: 'Search cards' },
  { keys: 'n', description: 'New card in the current list (on a board)' },
  { keys: 'Enter', description: 'Open the focused card' },
  { keys: 'Space', description: 'Pick up / drop the focused card' },
  { keys: 'Esc', description: 'Close a window, menu or search' },
  { keys: '?', description: 'Show keyboard shortcuts' },
];
