import { BoardFormModal } from '@/features/boards/BoardFormModal';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import { CreateWorkspaceModal } from '@/features/workspaces/CreateWorkspaceModal';

/** Renders whichever create dialog is open (see useCreateDialogs). */
export function CreateDialogs() {
  const dialog = useCreateDialogs((state) => state.dialog);
  const close = useCreateDialogs((state) => state.close);
  if (dialog?.kind === 'board') {
    return <BoardFormModal open onClose={close} workspaceId={dialog.workspaceId} />;
  }
  if (dialog?.kind === 'workspace') return <CreateWorkspaceModal onClose={close} />;
  return null;
}
