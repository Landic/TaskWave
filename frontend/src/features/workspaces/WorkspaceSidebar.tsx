import { clsx } from 'clsx';
import { LayoutGrid, Plus, Settings, Users } from 'lucide-react';
import { NavLink, useParams } from 'react-router-dom';

import { useWorkspaceBoards } from '@/features/boards/api';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import { WorkspaceIcon } from '@/features/workspaces/WorkspaceIcon';
import type { Workspace } from '@/shared/api/types';
import { backgroundStyle } from '@/shared/lib/boardBackground';
import { atLeast, ROLE_LABEL } from '@/shared/lib/roles';
import { Skeleton } from '@/shared/ui/Skeleton';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive
      ? 'bg-primary-50 text-primary-700 dark:bg-ink-700 dark:text-white'
      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-ink-800',
  );

/** Workspace navigation (mockup page 3): sections and the list of boards. */
export function WorkspaceSidebar({ workspace }: { workspace: Workspace }) {
  const { boardId } = useParams();
  const boards = useWorkspaceBoards(workspace.id);
  const openBoard = useCreateDialogs((state) => state.openBoard);
  const base = `/workspaces/${workspace.id}`;

  return (
    <nav aria-label={`${workspace.name} workspace`} className="flex flex-col gap-6 p-4">
      <div className="flex items-center gap-3 px-1">
        <WorkspaceIcon workspace={workspace} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{workspace.name}</p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {ROLE_LABEL[workspace.my_role]} · {workspace.members_count}{' '}
            {workspace.members_count === 1 ? 'member' : 'members'}
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-0.5">
        <li>
          <NavLink to={base} end className={linkClass}>
            <LayoutGrid className="size-4" aria-hidden="true" />
            All boards
          </NavLink>
        </li>
        <li>
          <NavLink to={`${base}/members`} className={linkClass}>
            <Users className="size-4" aria-hidden="true" />
            Members
          </NavLink>
        </li>
        <li>
          <NavLink to={`${base}/settings`} className={linkClass}>
            <Settings className="size-4" aria-hidden="true" />
            Workspace settings
          </NavLink>
        </li>
      </ul>
      <div className="flex flex-col gap-1">
        <h2 className="px-3 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          Boards
        </h2>
        {boards.isPending ? (
          <div className="flex flex-col gap-2 px-3 py-1">
            <Skeleton className="h-5" />
            <Skeleton className="h-5" />
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {(boards.data ?? []).map((board) => (
              <li key={board.id}>
                <NavLink
                  to={`/boards/${board.id}`}
                  aria-current={board.id === boardId ? 'page' : undefined}
                  className={() => linkClass({ isActive: board.id === boardId })}
                >
                  <span
                    aria-hidden="true"
                    style={backgroundStyle(board.background)}
                    className="size-4 shrink-0 rounded"
                  />
                  <span className="truncate">{board.title}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        )}
        {atLeast(workspace.my_role, 'member') && (
          <button
            type="button"
            onClick={() => openBoard(workspace.id)}
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-ink-800"
          >
            <Plus className="size-4" aria-hidden="true" />
            Create board
          </button>
        )}
      </div>
    </nav>
  );
}
