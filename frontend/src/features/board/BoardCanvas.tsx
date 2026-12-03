import { useMemo } from 'react';

import { tempId, useCreateList } from '@/features/board/api';
import { Composer } from '@/features/board/Composers';
import { FilterBar } from '@/features/board/FilterBar';
import { matchesFilters } from '@/features/board/filters';
import { ListColumn } from '@/features/board/ListColumn';
import { useBoardFilters, useNow } from '@/features/board/useBoardFilters';
import type { BoardDetail } from '@/shared/api/types';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Skeleton } from '@/shared/ui/Skeleton';

interface BoardCanvasProps {
  board: BoardDetail;
  canEdit: boolean;
  userId?: string;
}

/** Filter bar and the horizontally scrolling lists. */
export function BoardCanvas({ board, canEdit, userId }: BoardCanvasProps) {
  const { filters, setFilters, active } = useBoardFilters();
  const now = useNow();
  const createList = useCreateList(board.id);

  const lists = useMemo(
    () =>
      board.lists.map((list) => ({
        list,
        cards: active
          ? list.cards.filter((card) => matchesFilters(card, filters, { now, userId }))
          : list.cards,
      })),
    [board.lists, active, filters, now, userId],
  );
  const total = board.lists.reduce((sum, list) => sum + list.cards.length, 0);
  const shown = lists.reduce((sum, item) => sum + item.cards.length, 0);

  return (
    <>
      <FilterBar
        filters={filters}
        onChange={setFilters}
        shown={shown}
        total={total}
        className="px-4 pb-3 sm:px-6"
      />
      <div
        className="relative flex min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-4 sm:snap-none sm:px-6"
        // Keyboard users can scroll the lists sideways
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="region"
        aria-label="Lists"
      >
        {lists.map(({ list, cards }) => (
          <ListColumn
            key={list.id}
            boardId={board.id}
            list={list}
            visibleCards={cards}
            filtered={active}
            canEdit={canEdit}
            now={now}
          />
        ))}
        {canEdit ? (
          <div className="w-[85vw] max-w-72 shrink-0 snap-start rounded-xl bg-white/20 p-2 sm:w-72 [&>button]:text-white [&>button]:hover:bg-white/15">
            <Composer
              openLabel={board.lists.length === 0 ? 'Add a list' : 'Add another list'}
              fieldLabel="New list title"
              submitLabel="Add list"
              placeholder="Enter list title…"
              maxLength={100}
              onSubmit={(title) => createList.mutate({ title, tempId: tempId() })}
            />
          </div>
        ) : (
          board.lists.length === 0 && (
            <div className="w-full max-w-md rounded-xl bg-white/90 text-slate-900 shadow-sm dark:bg-ink-900/90 dark:text-slate-100">
              <EmptyState
                className="py-8"
                title="No lists yet"
                description="This board is empty."
              />
            </div>
          )
        )}
      </div>
    </>
  );
}

/** Placeholder with the shape of a board while it loads. */
export function BoardSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-slate-300 dark:bg-ink-800"
      aria-busy="true"
      aria-label="Loading board"
    >
      <div className="flex items-center gap-3 px-4 py-4 sm:px-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-9 w-9" />
        <Skeleton className="h-9 w-24" />
      </div>
      <div className="flex gap-3 overflow-hidden px-4 sm:px-6">
        {[4, 2, 3].map((cards, index) => (
          <div
            key={index}
            className="flex w-72 shrink-0 flex-col gap-2 rounded-xl bg-slate-100 p-2 dark:bg-ink-900"
          >
            <Skeleton className="h-6 w-32" />
            {Array.from({ length: cards }, (_, card) => (
              <Skeleton key={card} className="h-16 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
