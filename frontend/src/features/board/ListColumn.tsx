import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { clsx } from 'clsx';
import { GripVertical } from 'lucide-react';
import { memo, useState, type KeyboardEvent, type KeyboardEventHandler } from 'react';

import { isTemp, tempId, useCreateCard, useUpdateList } from '@/features/board/api';
import { useBoardLookup } from '@/features/board/boardLookup';
import { CardTile } from '@/features/board/CardTile';
import { Composer } from '@/features/board/Composers';
import { ListMenu } from '@/features/board/ListMenu';
import type { BoardListWithCards, CardPreview } from '@/shared/api/types';
import { InlineEdit } from '@/shared/ui/InlineEdit';

interface ListColumnProps {
  boardId: string;
  list: BoardListWithCards;
  /** Cards that pass the filters (all cards when no filter is set) */
  visibleCards: CardPreview[];
  filtered: boolean;
  canEdit: boolean;
  now: Date;
  /** Changes when the mobile "+" button asks for the "Add card" composer of this list */
  composerSignal?: number;
}

interface SortableCardProps {
  card: CardPreview;
  listId: string;
  now: Date;
  canEdit: boolean;
}

/** A draggable card; while it is dragged its place shows as a gap. Click or Enter opens it. */
const SortableCard = memo(function SortableCard({ card, listId, now, canEdit }: SortableCardProps) {
  const lookup = useBoardLookup();
  const pending = isTemp(card.id);
  const disabled = !canEdit || pending;
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: 'card', listId },
    disabled,
    // Cards do not change size while dragging; 500 observers made drag start slow
    resizeObserverConfig: { disabled: true },
  });
  const open = () => {
    if (!pending) lookup?.openCard(card.id);
  };
  // Space picks the card up for a keyboard drag; Enter opens it
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault();
      open();
      return;
    }
    if (!disabled)
      (listeners?.onKeyDown as KeyboardEventHandler<HTMLDivElement> | undefined)?.(event);
  };
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx('rounded-lg', isDragging && 'bg-slate-300/80 dark:bg-ink-700')}
    >
      <div
        role="button"
        tabIndex={0}
        className={clsx(
          'cursor-pointer rounded-lg outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary-500',
          !disabled && 'touch-manipulation active:cursor-grabbing',
          isDragging && 'invisible',
        )}
        // The card content (labels, title, badges) is the accessible name
        {...(disabled ? {} : { ...attributes, ...listeners })}
        onClick={open}
        onKeyDown={onKeyDown}
      >
        <CardTile card={card} now={now} />
      </div>
    </li>
  );
});

/** One list on the board: header with WIP badge, cards and the "Add card" composer. */
export const ListColumn = memo(function ListColumn({
  boardId,
  list,
  visibleCards,
  filtered,
  canEdit,
  now,
  composerSignal,
}: ListColumnProps) {
  const updateList = useUpdateList(boardId);
  const createCard = useCreateCard(boardId);
  const [renaming, setRenaming] = useState(false);
  const pending = isTemp(list.id);
  const total = list.cards.length;
  const overLimit = list.wip_limit !== null && total > list.wip_limit;
  const headingId = `list-${list.id}-title`;
  const editable = canEdit && !pending;
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: list.id,
    data: { type: 'list' },
    disabled: !editable || renaming,
  });
  // The header drags with the pointer; the grip button also drags with the keyboard, so typing
  // in the title field never starts a drag
  const { onKeyDown, ...pointerListeners } = listeners ?? {};

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-labelledby={headingId}
      className={clsx(
        'group/list flex max-h-full w-[calc(100vw-2rem)] shrink-0 snap-start flex-col rounded-xl bg-slate-100 text-slate-900 shadow-sm md:w-72 dark:bg-ink-900 dark:text-slate-100',
        overLimit && 'ring-2 ring-red-500',
        pending && 'opacity-70',
        isDragging && 'opacity-40',
      )}
    >
      <header
        className={clsx('flex items-center gap-1 px-2 pt-2 pb-1', editable && 'touch-manipulation')}
        {...(editable ? pointerListeners : {})}
      >
        {editable && !renaming && (
          <button
            type="button"
            {...attributes}
            onKeyDown={onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined}
            aria-label={`Move list: ${list.title}`}
            className="-mr-1 hidden size-6 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 opacity-0 group-hover/list:opacity-100 focus-visible:opacity-100 md:inline-flex dark:text-slate-500"
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
        )}
        <h2 id={headingId} className="flex min-w-0 flex-1 items-center text-sm font-semibold">
          {editable ? (
            <InlineEdit
              value={list.title}
              label="List title"
              editing={renaming}
              onEditingChange={setRenaming}
              onSave={(title) => updateList.mutate({ listId: list.id, changes: { title } })}
              className="h-8 hover:bg-slate-200 dark:hover:bg-ink-700"
              inputClassName="h-8 w-full text-sm font-semibold"
            />
          ) : (
            <span className="truncate px-1.5">{list.title}</span>
          )}
        </h2>
        {!renaming && (
          <>
            <span
              className="shrink-0 px-1 text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400"
              aria-label={
                filtered
                  ? `${visibleCards.length} of ${total} cards shown`
                  : `${total} ${total === 1 ? 'card' : 'cards'}`
              }
            >
              {filtered ? `${visibleCards.length}/${total}` : total}
            </span>
            {list.wip_limit !== null && (
              <span
                className={clsx(
                  'shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums',
                  overLimit
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-ink-700 dark:text-slate-300',
                )}
                title={overLimit ? 'WIP limit exceeded' : 'WIP limit'}
              >
                <span className="sr-only">
                  {overLimit ? 'WIP limit exceeded: ' : 'WIP limit: '}
                </span>
                WIP {total} / {list.wip_limit}
              </span>
            )}
            {editable && (
              <ListMenu boardId={boardId} list={list} onRename={() => setRenaming(true)} />
            )}
          </>
        )}
      </header>

      <SortableContext
        items={visibleCards.map((card) => card.id)}
        strategy={verticalListSortingStrategy}
      >
        <ol
          aria-label={`Cards in ${list.title}`}
          className="flex min-h-1 flex-col gap-2 overflow-y-auto px-2 py-1"
        >
          {visibleCards.map((card) => (
            <SortableCard key={card.id} card={card} listId={list.id} now={now} canEdit={editable} />
          ))}
        </ol>
      </SortableContext>
      {filtered && visibleCards.length === 0 && total > 0 && (
        <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
          No cards match the filters.
        </p>
      )}

      {editable && (
        <div className="p-2">
          <Composer
            openLabel="Add card"
            fieldLabel={`New card title in ${list.title}`}
            submitLabel="Add card"
            placeholder="Enter a title for this card…"
            maxLength={300}
            multiline
            openSignal={composerSignal}
            onSubmit={(title) => createCard.mutate({ listId: list.id, title, tempId: tempId() })}
          />
        </div>
      )}
    </section>
  );
});
