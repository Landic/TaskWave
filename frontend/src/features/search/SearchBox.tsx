import { clsx } from 'clsx';
import { Search } from 'lucide-react';
import { forwardRef, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { SEARCH_DEBOUNCE_MS, useCardSearch, useDebouncedValue } from '@/features/search/api';
import { plainSnippet } from '@/features/search/snippet';
import type { SearchHit } from '@/shared/api/types';
import { useOutsideClick } from '@/shared/lib/focus';
import { Spinner } from '@/shared/ui/Spinner';

interface BoardGroup {
  id: string;
  title: string;
  hits: SearchHit[];
}

/** Boards in the order of their best result; results keep their rank inside a board. */
function groupByBoard(hits: SearchHit[]): BoardGroup[] {
  const groups = new Map<string, BoardGroup>();
  for (const hit of hits) {
    const group = groups.get(hit.board.id) ?? {
      id: hit.board.id,
      title: hit.board.title,
      hits: [],
    };
    group.hits.push(hit);
    groups.set(hit.board.id, group);
  }
  return [...groups.values()];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The text with every occurrence of the query marked. */
export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'gi'));
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="rounded-sm bg-amber-200 text-inherit dark:bg-amber-500/40">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

interface SearchBoxProps {
  className?: string;
  /** Shows the "/" shortcut hint */
  showHint?: boolean;
  /** Called after a card was opened (the phone search panel closes) */
  onDone?: () => void;
}

/** Card search with results by board (ARIA combobox): arrows move, Enter opens, Esc closes. */
export const SearchBox = forwardRef<HTMLInputElement, SearchBoxProps>(function SearchBox(
  { className, showHint = false, onDone },
  ref,
) {
  const { boardId } = useParams();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [boardOnly, setBoardOnly] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  const query = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);
  const scope = boardOnly && boardId ? boardId : null;
  const search = useCardSearch(query, scope);
  const groups = useMemo(
    () => groupByBoard(query ? (search.data?.pages.flatMap((page) => page.items) ?? []) : []),
    [query, search.data],
  );
  const options = useMemo(() => groups.flatMap((group) => group.hits), [groups]);

  // A new query starts from its best result
  const [seenQuery, setSeenQuery] = useState(query);
  if (query !== seenQuery) {
    setSeenQuery(query);
    setActive(0);
  }
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
  const expanded = open && text.trim().length > 0;
  const waiting = text.trim() !== query || (search.isFetching && !search.isFetchingNextPage);

  useOutsideClick([containerRef], expanded, () => setOpen(false));

  useEffect(() => {
    if (!expanded) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest' });
    // optionId depends only on the stable listbox id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, activeIndex]);

  const openHit = (hit: SearchHit) => {
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    navigate(`/boards/${hit.board.id}/cards/${hit.card.id}`);
    onDone?.();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        setOpen(true);
        if (!options.length) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((activeIndex + step + options.length) % options.length);
        return;
      }
      case 'Enter': {
        event.preventDefault();
        const hit = options[activeIndex];
        if (expanded && hit) openHit(hit);
        return;
      }
      case 'Escape':
        // Esc closes the results, then clears the text, then leaves the field
        event.preventDefault();
        event.stopPropagation();
        if (expanded) setOpen(false);
        else if (text) setText('');
        else event.currentTarget.blur();
        return;
    }
  };

  let body;
  if (search.isError) {
    body = (
      <p role="alert" className="px-4 py-6 text-center text-sm text-red-600 dark:text-red-400">
        Search failed. Please try again.
      </p>
    );
  } else if (options.length === 0) {
    body = waiting ? (
      <div className="flex justify-center py-6">
        <Spinner label="Searching…" />
      </div>
    ) : (
      <p className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
        No cards match “{query}”
      </p>
    );
  }

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="search"
          role="combobox"
          aria-label="Search cards"
          aria-expanded={expanded}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={expanded && options.length ? optionId(activeIndex) : undefined}
          placeholder="Search cards"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-10 w-full rounded-lg border border-transparent bg-slate-100 pr-10 pl-9 text-base placeholder:text-slate-500 focus:border-primary-500 focus:bg-white focus:outline-none sm:text-sm dark:bg-ink-800 dark:placeholder:text-slate-400 dark:focus:bg-ink-900 [&::-webkit-search-cancel-button]:hidden"
        />
        {showHint && !text && (
          <kbd
            className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-slate-300 px-1.5 text-xs text-slate-500 dark:border-ink-600 dark:text-slate-400"
            aria-hidden="true"
          >
            /
          </kbd>
        )}
      </form>

      <p role="status" className="sr-only">
        {expanded && !waiting && !search.isError
          ? `${options.length}${search.hasNextPage ? '+' : ''} ${options.length === 1 ? 'card' : 'cards'} found`
          : ''}
      </p>

      {expanded && (
        <div className="absolute top-full left-0 z-40 mt-2 w-full min-w-72 animate-fade-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg md:min-w-[28rem] dark:border-ink-700 dark:bg-ink-900">
          {boardId && (
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 text-sm dark:border-ink-700">
              <span className="text-slate-500 dark:text-slate-400">
                {boardOnly ? 'This board' : 'All boards'}
              </span>
              <button
                type="button"
                aria-pressed={boardOnly}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setBoardOnly((value) => !value)}
                className="rounded-md px-2 py-1 font-medium text-primary-700 hover:bg-primary-50 dark:text-primary-300 dark:hover:bg-ink-800"
              >
                Only this board
              </button>
            </div>
          )}
          {body}
          {options.length > 0 && (
            <div
              id={listboxId}
              role="listbox"
              aria-label="Search results"
              className="max-h-[min(26rem,65vh)] overflow-y-auto"
            >
              {groups.map((group) => {
                const headingId = `${listboxId}-board-${group.id}`;
                return (
                  <div key={group.id} role="group" aria-labelledby={headingId}>
                    <div
                      id={headingId}
                      className="sticky top-0 bg-slate-50 px-4 py-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:bg-ink-800 dark:text-slate-400"
                    >
                      {group.title}
                    </div>
                    {group.hits.map((hit) => {
                      const index = options.indexOf(hit);
                      const selected = index === activeIndex;
                      return (
                        // Options are chosen with the keyboard through the field (aria-activedescendant)
                        // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                        <div
                          key={hit.card.id}
                          id={optionId(index)}
                          role="option"
                          aria-selected={selected}
                          tabIndex={-1}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseMove={() => setActive(index)}
                          onClick={() => openHit(hit)}
                          className={clsx(
                            'cursor-pointer px-4 py-2.5 text-sm',
                            selected && 'bg-primary-50 dark:bg-primary-900/40',
                          )}
                        >
                          <span className="block truncate font-medium">
                            <Highlight text={hit.card.title} query={query} />
                          </span>
                          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                            in {hit.list.title}
                          </span>
                          {hit.snippet && (
                            <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600 dark:text-slate-300">
                              <Highlight
                                text={plainSnippet(hit.snippet)}
                                query={hit.matched_in === 'description' ? query : ''}
                              />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
          {search.hasNextPage && options.length > 0 && (
            <div className="border-t border-slate-200 p-1.5 dark:border-ink-700">
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void search.fetchNextPage()}
                disabled={search.isFetchingNextPage}
                className="w-full rounded-md py-1.5 text-sm font-medium text-primary-700 hover:bg-primary-50 disabled:opacity-60 dark:text-primary-300 dark:hover:bg-ink-800"
              >
                {search.isFetchingNextPage ? 'Loading…' : 'Show more results'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
