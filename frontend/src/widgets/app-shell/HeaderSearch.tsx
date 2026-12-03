import { clsx } from 'clsx';
import { Search } from 'lucide-react';
import { forwardRef, useEffect, useRef, useState } from 'react';

import { IconButton } from '@/shared/ui/IconButton';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const SearchInput = forwardRef<HTMLInputElement, { className?: string; showHint?: boolean }>(
  function SearchInput({ className, showHint = false }, ref) {
    return (
      <form
        role="search"
        className={clsx('relative', className)}
        onSubmit={(event) => event.preventDefault()}
      >
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="search"
          aria-label="Search cards"
          placeholder="Search cards"
          className="h-10 w-full rounded-lg border border-transparent bg-slate-100 pr-10 pl-9 text-base placeholder:text-slate-500 focus:border-primary-500 focus:bg-white focus:outline-none sm:text-sm dark:bg-ink-800 dark:placeholder:text-slate-400 dark:focus:bg-ink-900"
        />
        {showHint && (
          <kbd
            className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-slate-300 px-1.5 text-xs text-slate-500 dark:border-ink-600 dark:text-slate-400"
            aria-hidden="true"
          >
            /
          </kbd>
        )}
      </form>
    );
  },
);

/**
 * Card search in the header (results arrive with the search feature).
 * Desktop: inline field focused by "/"; phones: icon that reveals a full-width field.
 */
export function HeaderSearch() {
  const desktopRef = useRef<HTMLInputElement>(null);
  const mobileRef = useRef<HTMLInputElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const input = desktopRef.current?.offsetParent ? desktopRef.current : null;
      event.preventDefault();
      if (input) input.focus();
      else setMobileOpen(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (mobileOpen) mobileRef.current?.focus();
  }, [mobileOpen]);

  return (
    <>
      <SearchInput ref={desktopRef} showHint className="hidden w-full max-w-md md:block" />
      <IconButton
        className="md:hidden"
        label={mobileOpen ? 'Close search' : 'Search cards'}
        aria-expanded={mobileOpen}
        icon={<Search className="size-5" aria-hidden="true" />}
        onClick={() => setMobileOpen((value) => !value)}
      />
      {mobileOpen && (
        <div className="absolute inset-x-0 top-full border-b border-slate-200 bg-white p-3 md:hidden dark:border-ink-700 dark:bg-ink-900">
          <SearchInput ref={mobileRef} />
        </div>
      )}
    </>
  );
}
