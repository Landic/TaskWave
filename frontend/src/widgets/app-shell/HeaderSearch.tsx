import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { SearchBox } from '@/features/search/SearchBox';
import { useHotkey } from '@/shared/lib/hotkeys';
import { IconButton } from '@/shared/ui/IconButton';

/**
 * Card search in the header.
 * Desktop: inline field focused by "/"; phones: icon that reveals a full-width field.
 */
export function HeaderSearch() {
  const desktopRef = useRef<HTMLInputElement>(null);
  const mobileRef = useRef<HTMLInputElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useHotkey('/', () => {
    const input = desktopRef.current?.offsetParent ? desktopRef.current : null;
    if (input) input.focus();
    else if (mobileOpen) mobileRef.current?.focus();
    else setMobileOpen(true);
  });

  useEffect(() => {
    if (mobileOpen) mobileRef.current?.focus();
  }, [mobileOpen]);

  return (
    <>
      <SearchBox ref={desktopRef} showHint className="hidden w-full max-w-md md:block" />
      <IconButton
        className="md:hidden"
        label={mobileOpen ? 'Close search' : 'Search cards'}
        aria-expanded={mobileOpen}
        icon={<Search className="size-5" aria-hidden="true" />}
        onClick={() => setMobileOpen((value) => !value)}
      />
      {mobileOpen && (
        <div className="absolute inset-x-0 top-full border-b border-slate-200 bg-white p-3 md:hidden dark:border-ink-700 dark:bg-ink-900">
          <SearchBox ref={mobileRef} onDone={() => setMobileOpen(false)} />
        </div>
      )}
    </>
  );
}
