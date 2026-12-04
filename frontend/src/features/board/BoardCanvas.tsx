import { DndContext, DragOverlay, useDroppable } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import { clsx } from 'clsx';
import { Plus } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { tempId, useCreateList } from '@/features/board/api';
import { CardTile } from '@/features/board/CardTile';
import { Composer } from '@/features/board/Composers';
import { FilterBar } from '@/features/board/FilterBar';
import { hasActiveFilters, matchesFilters } from '@/features/board/filters';
import { ListColumn } from '@/features/board/ListColumn';
import { useBoardDnd, type Column } from '@/features/board/useBoardDnd';
import { useBoardFilters, useNow } from '@/features/board/useBoardFilters';
import type { BoardDetail } from '@/shared/api/types';
import { useHotkey } from '@/shared/lib/hotkeys';
import { prefersReducedMotion } from '@/shared/lib/motion';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Skeleton } from '@/shared/ui/Skeleton';

interface ListTabProps {
  column: Column;
  active: boolean;
  onSelect: () => void;
}

/** Mobile list tab "Title · N"; a card held over it moves to that list. */
function ListTab({ column, active, onSelect }: ListTabProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `tab:${column.list.id}`,
    data: { type: 'tab', listId: column.list.id },
  });
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-current={active || undefined}
      onClick={onSelect}
      className={clsx(
        'h-9 shrink-0 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors',
        active ? 'bg-white text-slate-900' : 'bg-white/15 text-white hover:bg-white/25',
        isOver && 'ring-2 ring-white ring-offset-2 ring-offset-primary-600',
      )}
    >
      {column.list.title} · {column.list.cards.length}
    </button>
  );
}

/** Column preview that follows the pointer while a list is dragged. */
function ListDragPreview({ column }: { column: Column }) {
  return (
    <div className="w-72 rotate-2 rounded-xl bg-slate-100 p-2 text-slate-900 shadow-2xl dark:bg-ink-900 dark:text-slate-100">
      <p className="px-1.5 pb-2 text-sm font-semibold">{column.list.title}</p>
      <div className="flex flex-col gap-2">
        {column.cards.slice(0, 4).map((card) => (
          <div
            key={card.id}
            className="truncate rounded-lg bg-white px-3 py-2 text-sm shadow-xs dark:bg-ink-800"
          >
            {card.title}
          </div>
        ))}
        {column.cards.length > 4 && (
          <p className="px-1.5 text-xs text-slate-500">+{column.cards.length - 4} more</p>
        )}
      </div>
    </div>
  );
}

interface BoardCanvasProps {
  board: BoardDetail;
  canEdit: boolean;
  userId?: string;
}

/** Filter bar and the horizontally scrolling lists with drag and drop. */
export function BoardCanvas({ board, canEdit, userId }: BoardCanvasProps) {
  const { filters: urlFilters, setFilters } = useBoardFilters();
  // A label deleted since the link was made filters nothing
  const filters = useMemo(() => {
    const known = new Set(board.labels.map((label) => label.id));
    const labels = urlFilters.labels.filter((id) => known.has(id));
    return labels.length === urlFilters.labels.length ? urlFilters : { ...urlFilters, labels };
  }, [urlFilters, board.labels]);
  const active = hasActiveFilters(filters);
  const now = useNow();
  const createList = useCreateList(board.id);
  const [current, setCurrent] = useState(0);
  const [composer, setComposer] = useState<{ listId: string; signal: number } | null>(null);

  const filtered = useMemo<Column[]>(
    () =>
      board.lists.map((list) => ({
        list,
        cards: active
          ? list.cards.filter((card) => matchesFilters(card, filters, { now, userId }))
          : list.cards,
      })),
    [board.lists, active, filters, now, userId],
  );
  const scrollerRef = useRef<HTMLDivElement>(null);
  const showList = useCallback((index: number) => {
    const scroller = scrollerRef.current;
    const section = scroller?.querySelectorAll<HTMLElement>(':scope > section')[index];
    if (!scroller || !section) return;
    setCurrent(index);
    scroller.scrollTo?.({
      left: section.offsetLeft - 16,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  const dnd = useBoardDnd(board, filtered, (listId) =>
    showList(board.lists.findIndex((list) => list.id === listId)),
  );
  const columns = dnd.columns;
  const total = board.lists.reduce((sum, list) => sum + list.cards.length, 0);
  const shown = filtered.reduce((sum, item) => sum + item.cards.length, 0);
  // Lists can disappear (archived, deleted): keep the current tab in range
  const currentIndex = Math.max(0, Math.min(current, columns.length - 1));
  const currentColumn = columns[currentIndex];

  // "n": a new card in the list that has focus, else in the current list
  useHotkey(
    'n',
    () => {
      const sections = scrollerRef.current?.querySelectorAll<HTMLElement>(':scope > section');
      const focused = sections
        ? [...sections].findIndex((section) => section.contains(document.activeElement))
        : -1;
      const index = focused >= 0 ? focused : currentIndex;
      const column = columns[index];
      if (!column) return;
      showList(index);
      setComposer((value) => ({ listId: column.list.id, signal: (value?.signal ?? 0) + 1 }));
    },
    canEdit && columns.length > 0,
  );

  // Mobile: the list in view is the current tab
  const onScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const sections = [...scroller.querySelectorAll<HTMLElement>(':scope > section')];
    const left = scroller.scrollLeft + scroller.clientWidth / 3;
    let index = 0;
    sections.forEach((section, i) => {
      if (section.offsetLeft <= left) index = i;
    });
    setCurrent(index);
  }, []);

  const dragged =
    dnd.active?.type === 'card'
      ? columns.flatMap((column) => column.cards).find((card) => card.id === dnd.active?.id)
      : undefined;
  const draggedList =
    dnd.active?.type === 'list'
      ? columns.find((column) => column.list.id === dnd.active?.id)
      : undefined;

  return (
    <DndContext {...dnd.dndProps}>
      <FilterBar
        filters={filters}
        onChange={setFilters}
        shown={shown}
        total={total}
        labels={board.labels}
        canFilterMine={Boolean(userId)}
        className="px-4 pb-3 sm:px-6"
      />
      {columns.length > 1 && (
        <nav
          aria-label="Lists"
          className="flex shrink-0 [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-3 md:hidden"
        >
          {columns.map((column, index) => (
            <ListTab
              key={column.list.id}
              column={column}
              active={index === currentIndex}
              onSelect={() => showList(index)}
            />
          ))}
        </nav>
      )}
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="relative flex min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-4 md:snap-none md:px-6"
        // Keyboard users can scroll the lists sideways
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="region"
        aria-label="Board lists"
      >
        <SortableContext
          items={columns.map((column) => column.list.id)}
          strategy={horizontalListSortingStrategy}
        >
          {columns.map(({ list, cards }) => (
            <ListColumn
              key={list.id}
              boardId={board.id}
              list={list}
              visibleCards={cards}
              filtered={active}
              canEdit={canEdit}
              now={now}
              composerSignal={composer?.listId === list.id ? composer.signal : undefined}
            />
          ))}
        </SortableContext>
        {canEdit ? (
          <div className="w-[calc(100vw-2rem)] shrink-0 snap-start rounded-xl bg-white/20 p-2 md:w-72 [&>button]:text-white [&>button]:hover:bg-white/15">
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

      {canEdit && currentColumn && (
        <button
          type="button"
          aria-label={`Add card to ${currentColumn.list.title}`}
          onClick={() =>
            setComposer((value) => ({
              listId: currentColumn.list.id,
              signal: (value?.signal ?? 0) + 1,
            }))
          }
          className="fixed right-5 bottom-5 z-20 inline-flex h-14 items-center gap-2 rounded-full bg-primary-600 px-5 font-semibold text-white shadow-lg hover:bg-primary-700 md:hidden dark:bg-primary-400 dark:text-ink-950"
        >
          <Plus className="size-5" aria-hidden="true" />
          Card
        </button>
      )}

      {createPortal(
        <DragOverlay dropAnimation={{ duration: 180, easing: 'ease-out' }}>
          {dragged && (
            <div className="rotate-2 cursor-grabbing shadow-2xl">
              <CardTile card={dragged} now={now} />
            </div>
          )}
          {draggedList && <ListDragPreview column={draggedList} />}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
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
