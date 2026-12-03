import { Archive, Gauge, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { useDeleteList, useUpdateList } from '@/features/board/api';
import type { BoardListWithCards } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';
import { toast } from '@/shared/ui/toast';

const MAX_WIP = 999;

interface WipLimitDialogProps {
  list: BoardListWithCards;
  onSave: (limit: number | null) => void;
  onClose: () => void;
}

function WipLimitDialog({ list, onSave, onClose }: WipLimitDialogProps) {
  const [value, setValue] = useState(list.wip_limit ? String(list.wip_limit) : '');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text) {
      onSave(null);
      return;
    }
    const limit = Number(text);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_WIP) {
      setError(`Enter a whole number from 1 to ${MAX_WIP}, or leave the field empty.`);
      return;
    }
    onSave(limit);
  };

  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      title="WIP limit"
      description={`The list is highlighted when it holds more cards than the limit. "${list.title}" has ${list.cards.length} now.`}
      footer={
        <>
          {list.wip_limit !== null && (
            <Button variant="ghost" className="mr-auto" onClick={() => onSave(null)}>
              Remove limit
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="wip-form">
            Save
          </Button>
        </>
      }
    >
      <form id="wip-form" onSubmit={submit} noValidate>
        <Input
          label="Maximum cards"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_WIP}
          value={value}
          error={error}
          hint="Leave empty for no limit."
          onChange={(event) => {
            setValue(event.target.value);
            setError(undefined);
          }}
        />
      </form>
    </Modal>
  );
}

interface ListMenuProps {
  boardId: string;
  list: BoardListWithCards;
  onRename: () => void;
}

/** "···" menu of a list: rename, WIP limit, archive, delete. */
export function ListMenu({ boardId, list, onRename }: ListMenuProps) {
  const update = useUpdateList(boardId);
  const remove = useDeleteList(boardId);
  const [dialog, setDialog] = useState<'wip' | 'delete' | null>(null);

  const items: MenuEntry[] = [
    { label: 'Rename list', icon: <Pencil className="size-4" />, onSelect: onRename },
    {
      label: list.wip_limit ? `WIP limit: ${list.wip_limit}` : 'Set WIP limit',
      icon: <Gauge className="size-4" />,
      onSelect: () => setDialog('wip'),
    },
    {
      label: 'Archive list',
      icon: <Archive className="size-4" />,
      onSelect: () =>
        update.mutate(
          { listId: list.id, changes: { is_archived: true } },
          { onSuccess: () => toast.success(`"${list.title}" archived`) },
        ),
    },
    { kind: 'separator' },
    {
      label: 'Delete list',
      icon: <Trash2 className="size-4" />,
      danger: true,
      onSelect: () => setDialog('delete'),
    },
  ];

  const cardsText =
    list.cards.length === 0
      ? ''
      : ` and its ${list.cards.length} ${list.cards.length === 1 ? 'card' : 'cards'}`;

  return (
    <>
      <DropdownMenu
        label={`List actions: ${list.title}`}
        items={items}
        trigger={({ ref, ...props }) => (
          <button
            ref={ref}
            type="button"
            aria-label={`List actions: ${list.title}`}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-ink-700 dark:hover:text-white"
            {...props}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </button>
        )}
      />
      {dialog === 'wip' && (
        <WipLimitDialog
          list={list}
          onClose={() => setDialog(null)}
          onSave={(wip_limit) => {
            setDialog(null);
            if (wip_limit !== list.wip_limit) {
              update.mutate({ listId: list.id, changes: { wip_limit } });
            }
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === 'delete'}
        title="Delete list?"
        description={`"${list.title}"${cardsText} will be deleted for good. Archive the list instead to keep its cards.`}
        confirmLabel="Delete list"
        onConfirm={() => {
          setDialog(null);
          remove.mutate(list.id, {
            onSuccess: () => toast.success(`"${list.title}" deleted`),
          });
        }}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
