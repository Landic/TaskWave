import { ArchiveRestore, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { useDeleteBoard, useUpdateBoard, useWorkspaceBoards } from '@/features/boards/api';
import type { Board, Workspace } from '@/shared/api/types';
import { backgroundStyle } from '@/shared/lib/boardBackground';
import { Button } from '@/shared/ui/Button';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { EmptyState, ErrorState } from '@/shared/ui/EmptyState';
import { Modal } from '@/shared/ui/Modal';
import { Skeleton } from '@/shared/ui/Skeleton';
import { toast } from '@/shared/ui/toast';

interface ArchivedBoardsModalProps {
  workspace: Workspace;
  onClose: () => void;
}

/** Archived boards of a workspace: restore or delete for good. */
export function ArchivedBoardsModal({ workspace, onClose }: ArchivedBoardsModalProps) {
  const archived = useWorkspaceBoards(workspace.id, true);
  const updateBoard = useUpdateBoard();
  const deleteBoard = useDeleteBoard();
  const [toDelete, setToDelete] = useState<Board | null>(null);

  const restore = (board: Board) =>
    updateBoard.mutate(
      { id: board.id, is_archived: false },
      { onSuccess: () => toast.success(`"${board.title}" restored`) },
    );

  const confirmDelete = () => {
    if (!toDelete) return;
    deleteBoard.mutate(toDelete.id, {
      onSuccess: () => {
        toast.success(`"${toDelete.title}" deleted`);
        setToDelete(null);
      },
    });
  };

  let content;
  if (archived.isPending) {
    content = (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  } else if (archived.isError) {
    content = <ErrorState onRetry={() => void archived.refetch()} />;
  } else if (archived.data.length === 0) {
    content = (
      <EmptyState
        className="py-8"
        title="No archived boards"
        description="Archived boards are hidden from the workspace but keep all their cards."
      />
    );
  } else {
    content = (
      <ul className="flex flex-col divide-y divide-slate-200 dark:divide-ink-700">
        {archived.data.map((board) => (
          <li key={board.id} className="flex items-center gap-3 py-2.5">
            <span
              aria-hidden="true"
              style={backgroundStyle(board.background)}
              className="size-9 shrink-0 rounded-lg"
            />
            <span className="min-w-0 flex-1 truncate font-medium">{board.title}</span>
            {board.can_manage && (
              <div className="flex shrink-0 gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => restore(board)}
                  leftIcon={<ArchiveRestore className="size-4" aria-hidden="true" />}
                  aria-label={`Restore ${board.title}`}
                >
                  <span className="hidden sm:inline">Restore</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600 dark:text-red-400"
                  onClick={() => setToDelete(board)}
                  leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
                  aria-label={`Delete ${board.title}`}
                >
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <Modal open={!toDelete} onClose={onClose} title={`Archived boards · ${workspace.name}`}>
        {content}
      </Modal>
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete board?"
        description={`"${toDelete?.title ?? ''}" and all its lists and cards will be deleted for good. This cannot be undone.`}
        confirmLabel="Delete board"
        loading={deleteBoard.isPending}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}
