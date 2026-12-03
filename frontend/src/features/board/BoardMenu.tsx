import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useDeleteBoard, useUpdateBoard } from '@/features/boards/api';
import { BoardFormModal } from '@/features/boards/BoardFormModal';
import type { Board } from '@/shared/api/types';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';
import { toast } from '@/shared/ui/toast';

export const glassButton =
  'inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-medium text-white transition-colors hover:bg-white/25';

/** Board settings menu for owners and admins. */
export function BoardMenu({ board }: { board: Board }) {
  const navigate = useNavigate();
  const update = useUpdateBoard();
  const remove = useDeleteBoard();
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);

  const setArchived = (is_archived: boolean) =>
    update.mutate(
      { id: board.id, is_archived },
      {
        onSuccess: () =>
          toast.success(is_archived ? `"${board.title}" archived` : `"${board.title}" restored`),
      },
    );

  const onDelete = () =>
    remove.mutate(board.id, {
      onSuccess: () => {
        toast.success(`"${board.title}" deleted`);
        navigate(`/workspaces/${board.workspace_id}`, { replace: true });
      },
    });

  const items: MenuEntry[] = [
    { label: 'Edit board', icon: <Pencil className="size-4" />, onSelect: () => setDialog('edit') },
    board.is_archived
      ? {
          label: 'Restore board',
          icon: <ArchiveRestore className="size-4" />,
          onSelect: () => setArchived(false),
        }
      : {
          label: 'Archive board',
          icon: <Archive className="size-4" />,
          onSelect: () => setArchived(true),
        },
    { kind: 'separator' },
    {
      label: 'Delete board',
      icon: <Trash2 className="size-4" />,
      danger: true,
      onSelect: () => setDialog('delete'),
    },
  ];

  return (
    <>
      <DropdownMenu
        label="Board menu"
        items={items}
        trigger={({ ref, ...props }) => (
          <button
            ref={ref}
            type="button"
            aria-label="Board menu"
            className={glassButton}
            {...props}
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </button>
        )}
      />
      <BoardFormModal open={dialog === 'edit'} board={board} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={dialog === 'delete'}
        title="Delete board?"
        description={`"${board.title}" and all its lists and cards will be deleted for good. This cannot be undone.`}
        confirmLabel="Delete board"
        loading={remove.isPending}
        onConfirm={onDelete}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
