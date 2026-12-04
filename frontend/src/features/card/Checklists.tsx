import { clsx } from 'clsx';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { isTemp } from '@/features/board/api';
import {
  useCreateItem,
  useDeleteChecklist,
  useDeleteItem,
  useUpdateChecklist,
  useUpdateItem,
} from '@/features/card/api';
import type { Card, Checklist, ChecklistItem } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { IconButton } from '@/shared/ui/IconButton';
import { InlineEdit } from '@/shared/ui/InlineEdit';

interface ItemRowProps {
  card: Card;
  item: ChecklistItem;
  canEdit: boolean;
}

function ItemRow({ card, item, canEdit }: ItemRowProps) {
  const update = useUpdateItem(card);
  const remove = useDeleteItem(card);
  const pending = isTemp(item.id);
  return (
    <li className="group flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-slate-50 dark:hover:bg-ink-800/60">
      <input
        type="checkbox"
        checked={item.is_done}
        disabled={!canEdit || pending}
        aria-label={item.text}
        onChange={(event) =>
          update.mutate({ itemId: item.id, changes: { is_done: event.target.checked } })
        }
        className="size-5 shrink-0 cursor-pointer accent-emerald-600 disabled:cursor-default"
      />
      <div
        className={clsx(
          'min-w-0 flex-1 text-sm',
          item.is_done && 'text-slate-500 line-through dark:text-slate-400',
        )}
      >
        {canEdit && !pending ? (
          <InlineEdit
            value={item.text}
            label="Item"
            maxLength={500}
            onSave={(text) => update.mutate({ itemId: item.id, changes: { text } })}
            className="w-full text-left"
          />
        ) : (
          item.text
        )}
      </div>
      {canEdit && !pending && (
        <IconButton
          size="sm"
          label={`Delete item ${item.text}`}
          icon={<Trash2 className="size-4" aria-hidden="true" />}
          onClick={() => remove.mutate(item.id)}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        />
      )}
    </li>
  );
}

function AddItem({ card, checklist }: { card: Card; checklist: Checklist }) {
  const create = useCreateItem(card);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    create.mutate({ checklist, text: value });
    setText('');
  };
  if (!open) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        leftIcon={<Plus className="size-4" aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Add an item
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <input
        // Opened on purpose by the user, so focus moves into the field
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        aria-label={`New item in ${checklist.title}`}
        value={text}
        maxLength={500}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
          }
        }}
        placeholder="Add an item"
        className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-ink-600 dark:bg-ink-800"
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm">
          Add
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  );
}

function ChecklistBlock({
  card,
  checklist,
  canEdit,
}: {
  card: Card;
  checklist: Checklist;
  canEdit: boolean;
}) {
  const [hideDone, setHideDone] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const rename = useUpdateChecklist(card);
  const remove = useDeleteChecklist(card);
  const done = checklist.items.filter((item) => item.is_done).length;
  const total = checklist.items.length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const items = hideDone ? checklist.items.filter((item) => !item.is_done) : checklist.items;
  const headingId = `checklist-${checklist.id}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={headingId} className="min-w-0 text-base font-semibold">
          {canEdit && !isTemp(checklist.id) ? (
            <InlineEdit
              value={checklist.title}
              label="Checklist title"
              onSave={(title) => rename.mutate({ checklistId: checklist.id, title })}
            />
          ) : (
            checklist.title
          )}
        </h3>
        <span className="text-sm text-slate-500 dark:text-slate-400">
          {done} of {total}
        </span>
        <div className="ml-auto flex gap-1">
          {done > 0 && (
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={hideDone}
              onClick={() => setHideDone(!hideDone)}
            >
              {hideDone ? 'Show completed' : 'Hide completed'}
            </Button>
          )}
          {canEdit && (
            <IconButton
              size="sm"
              label={`Delete checklist ${checklist.title}`}
              icon={<Trash2 className="size-4" aria-hidden="true" />}
              onClick={() => setConfirm(true)}
            />
          )}
        </div>
      </div>
      <div
        role="progressbar"
        aria-label={`${checklist.title} progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-ink-700"
      >
        <div
          className={clsx(
            'h-full rounded-full transition-[width]',
            percent === 100 ? 'bg-emerald-500' : 'bg-emerald-600',
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <ul className="flex flex-col">
        {items.map((item) => (
          <ItemRow key={item.id} card={card} item={item} canEdit={canEdit} />
        ))}
      </ul>
      {hideDone && done > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{done} completed hidden</p>
      )}
      {canEdit && <AddItem card={card} checklist={checklist} />}
      <ConfirmDialog
        open={confirm}
        title="Delete the checklist?"
        description={`"${checklist.title}" and its ${total} items will be deleted.`}
        confirmLabel="Delete"
        loading={remove.isPending}
        onClose={() => setConfirm(false)}
        onConfirm={() => remove.mutate(checklist.id, { onSettled: () => setConfirm(false) })}
      />
    </section>
  );
}

export function Checklists({ card, canEdit }: { card: Card; canEdit: boolean }) {
  if (card.checklists.length === 0) return null;
  return (
    <div className="flex flex-col gap-6">
      {card.checklists.map((checklist) => (
        <ChecklistBlock key={checklist.id} card={card} checklist={checklist} canEdit={canEdit} />
      ))}
    </div>
  );
}
