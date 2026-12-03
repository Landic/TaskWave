import { clsx } from 'clsx';
import { UserPlus, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { ArchivedBoardsModal } from '@/features/boards/ArchivedBoardsModal';
import { useWorkspaceBoards } from '@/features/boards/api';
import { BoardGrid, BoardTile, CreateBoardTile } from '@/features/boards/BoardTile';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import { InviteModal } from '@/features/workspaces/InviteModal';
import { WorkspaceIcon } from '@/features/workspaces/WorkspaceIcon';
import type { Workspace } from '@/shared/api/types';
import { atLeast, ROLE_LABEL } from '@/shared/lib/roles';
import { Button } from '@/shared/ui/Button';
import { ErrorState } from '@/shared/ui/EmptyState';
import { Skeleton } from '@/shared/ui/Skeleton';

export function TileSkeletons({ count = 3 }: { count?: number }) {
  return (
    <BoardGrid>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-28 rounded-xl sm:h-32" />
      ))}
    </BoardGrid>
  );
}

function membersLabel(workspace: Workspace): string {
  if (workspace.members_count <= 1) return 'only you';
  return `${workspace.members_count} members`;
}

export function WorkspaceBoardsSection({
  workspace,
  headingLevel = 2,
}: {
  workspace: Workspace;
  /** 1 on the workspace page (no link to itself), 2 on the home page */
  headingLevel?: 1 | 2;
}) {
  const boards = useWorkspaceBoards(workspace.id);
  const archived = useWorkspaceBoards(workspace.id, true);
  const openBoard = useCreateDialogs((state) => state.openBoard);
  const [dialog, setDialog] = useState<'invite' | 'archived' | null>(null);
  const canCreate = atLeast(workspace.my_role, 'member');
  const canInvite = !workspace.is_personal && atLeast(workspace.my_role, 'admin');
  const archivedCount = archived.data?.length ?? 0;
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const headingId = `workspace-${workspace.id}`;

  let grid: ReactNode;
  if (boards.isPending) grid = <TileSkeletons />;
  else if (boards.isError)
    grid = <ErrorState className="py-6" onRetry={() => void boards.refetch()} />;
  else
    grid = (
      <BoardGrid>
        {boards.data.map((board) => (
          <BoardTile key={board.id} board={board} />
        ))}
        {canCreate && <CreateBoardTile onClick={() => openBoard(workspace.id)} />}
        {!canCreate && boards.data.length === 0 && (
          <p className="text-sm text-slate-600 dark:text-slate-400">No boards yet.</p>
        )}
      </BoardGrid>
    );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <WorkspaceIcon workspace={workspace} />
        <div className="min-w-0 flex-1">
          <Heading
            id={headingId}
            className={clsx('truncate font-semibold', headingLevel === 1 ? 'text-2xl' : 'text-xl')}
          >
            {headingLevel === 1 ? (
              workspace.name
            ) : (
              <Link to={`/workspaces/${workspace.id}`} className="hover:underline">
                {workspace.name}
              </Link>
            )}
          </Heading>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Your role: <strong className="font-semibold">{ROLE_LABEL[workspace.my_role]}</strong> ·{' '}
            {membersLabel(workspace)}
          </p>
        </div>
        {!workspace.is_personal && (
          <div className="flex gap-2">
            <Link
              to={`/workspaces/${workspace.id}/members`}
              aria-label={`Members of ${workspace.name}`}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50 dark:border-ink-600 dark:bg-ink-800 dark:hover:bg-ink-700"
            >
              <Users className="size-4" aria-hidden="true" />
              Members
            </Link>
            {canInvite && (
              <Button
                size="sm"
                variant="secondary"
                className="h-9"
                onClick={() => setDialog('invite')}
                aria-label={`Invite to ${workspace.name}`}
                leftIcon={<UserPlus className="size-4" aria-hidden="true" />}
              >
                Invite
              </Button>
            )}
          </div>
        )}
      </div>
      {grid}
      {archivedCount > 0 && (
        <button
          type="button"
          onClick={() => setDialog('archived')}
          className="self-start text-sm font-medium text-primary-600 hover:underline dark:text-primary-300"
        >
          Archived boards ({archivedCount})
        </button>
      )}
      {dialog === 'invite' && <InviteModal workspace={workspace} onClose={() => setDialog(null)} />}
      {dialog === 'archived' && (
        <ArchivedBoardsModal workspace={workspace} onClose={() => setDialog(null)} />
      )}
    </section>
  );
}
