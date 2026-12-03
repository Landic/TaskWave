import { clsx } from 'clsx';
import { memo, useState } from 'react';

import { isTemp, tempId, useCreateCard, useUpdateList } from '@/features/board/api';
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
}

/** One list on the board: header with WIP badge, cards and the "Add card" composer. */
export const ListColumn = memo(function ListColumn({
  boardId,
  list,
  visibleCards,
  filtered,
  canEdit,
  now,
}: ListColumnProps) {
  const updateList = useUpdateList(boardId);
  const createCard = useCreateCard(boardId);
  const [renaming, setRenaming] = useState(false);
  const pending = isTemp(list.id);
  const total = list.cards.length;
  const overLimit = list.wip_limit !== null && total > list.wip_limit;
  const headingId = `list-${list.id}-title`;
  const editable = canEdit && !pending;

  return (
    <section
      aria-labelledby={headingId}
      className={clsx(
        'flex max-h-full w-[85vw] max-w-72 shrink-0 snap-start flex-col rounded-xl bg-slate-100 text-slate-900 shadow-sm sm:w-72 dark:bg-ink-900 dark:text-slate-100',
        overLimit && 'ring-2 ring-red-500',
        pending && 'opacity-70',
      )}
    >
      <header className="flex items-center gap-1 px-2 pt-2 pb-1">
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

      <ol
        aria-label={`Cards in ${list.title}`}
        className="flex min-h-1 flex-col gap-2 overflow-y-auto px-2 py-1"
      >
        {visibleCards.map((card) => (
          <li key={card.id}>
            <CardTile card={card} now={now} />
          </li>
        ))}
      </ol>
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
            onSubmit={(title) => createCard.mutate({ listId: list.id, title, tempId: tempId() })}
          />
        </div>
      )}
    </section>
  );
});
