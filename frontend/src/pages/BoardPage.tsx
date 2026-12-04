import { Lock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';

import { useSessionStore } from '@/features/auth/sessionStore';
import { BoardCanvas, BoardSkeleton } from '@/features/board/BoardCanvas';
import { BoardHeader } from '@/features/board/BoardHeader';
import { BoardLookupContext, type BoardLookup } from '@/features/board/boardLookup';
import { useBoard } from '@/features/boards/api';
import { useBoardSocket } from '@/features/realtime/useBoardSocket';
import { useWorkspace } from '@/features/workspaces/api';
import { WorkspaceSidebar } from '@/features/workspaces/WorkspaceSidebar';
import type { BoardOutletContext } from '@/pages/CardModalRoute';
import { AccessProblem } from '@/pages/workspace/WorkspaceLayout';
import { isApiError } from '@/shared/api/errors';
import type { BoardDetail, Workspace } from '@/shared/api/types';
import { backgroundStyle } from '@/shared/lib/boardBackground';
import { atLeast } from '@/shared/lib/roles';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Logo } from '@/shared/ui/Logo';
import { FullPageSpinner } from '@/shared/ui/Spinner';
import { AppShell } from '@/widgets/app-shell/AppShell';
import { ThemeToggle } from '@/widgets/app-shell/HeaderActions';

interface BoardViewProps {
  board: BoardDetail;
  signedIn: boolean;
  userId?: string;
  workspace?: Workspace;
}

function BoardView({ board, signedIn, userId, workspace }: BoardViewProps) {
  // Viewers, visitors and archived boards are read-only
  const canEdit = signedIn && atLeast(board.my_role, 'member') && !board.is_archived;
  const realtime = useBoardSocket(board.id);

  useEffect(() => {
    document.title = `${board.title} · TaskWave`;
  }, [board.title]);

  // Stable across navigation, so hundreds of memoized tiles do not re-render
  const navigate = useNavigate();
  const { search } = useLocation();
  const searchRef = useRef(search);
  useEffect(() => {
    searchRef.current = search;
  }, [search]);
  const openCard = useCallback(
    (cardId: string) =>
      navigate({ pathname: `/boards/${board.id}/cards/${cardId}`, search: searchRef.current }),
    [navigate, board.id],
  );
  const lookup = useMemo<BoardLookup>(
    () => ({
      labels: new Map(board.labels.map((label) => [label.id, label])),
      people: new Map(board.members.map((person) => [person.user.id, person.user])),
      openCard,
    }),
    [board.labels, board.members, openCard],
  );
  const outlet: BoardOutletContext = { board, signedIn };

  return (
    <BoardLookupContext.Provider value={lookup}>
      <div
        style={backgroundStyle(board.background)}
        className="flex min-h-0 flex-1 flex-col text-white"
      >
        <BoardHeader
          board={board}
          signedIn={signedIn}
          canEdit={canEdit}
          workspace={workspace}
          realtime={realtime}
        />
        {board.is_archived && (
          <p
            role="status"
            className="mx-4 mb-3 rounded-lg bg-amber-100 px-4 py-2.5 text-sm font-medium text-amber-900 sm:mx-6"
          >
            This board is archived. It is hidden from the workspace and read-only.
          </p>
        )}
        <BoardCanvas board={board} canEdit={canEdit} userId={userId} />
        <Outlet context={outlet} />
      </div>
    </BoardLookupContext.Provider>
  );
}

function GuestFrame({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-5 dark:border-ink-700 dark:bg-ink-900">
        <Link to="/" aria-label="TaskWave home" className="rounded-lg">
          <Logo textClassName="hidden sm:inline" />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Link
            to="/login"
            state={{ from: location }}
            className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold text-primary-700 hover:bg-primary-50 dark:text-primary-300 dark:hover:bg-ink-800"
          >
            Sign in
          </Link>
          <Link
            to="/register"
            state={{ from: location }}
            className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-3 text-sm font-semibold text-white hover:bg-primary-700"
          >
            Sign up
          </Link>
        </div>
      </header>
      <main id="main-content" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {children}
      </main>
    </div>
  );
}

/** /boards/:boardId — members see the workspace shell; public boards open without an account. */
export function BoardPage() {
  const { boardId = '' } = useParams();
  const status = useSessionStore((state) => state.status);
  const userId = useSessionStore((state) => state.user?.id);
  const signedIn = status === 'authenticated';
  const board = useBoard(boardId, status !== 'unknown');
  // Only workspace members get the sidebar; board guests and anonymous visitors do not
  const workspace = useWorkspace(signedIn ? board.data?.workspace_id : undefined);

  if (status === 'unknown') return <FullPageSpinner />;
  if (board.isPending) {
    return signedIn ? (
      <AppShell fitViewport>
        <BoardSkeleton />
      </AppShell>
    ) : (
      <GuestFrame>
        <BoardSkeleton />
      </GuestFrame>
    );
  }

  if (board.isError) {
    const content =
      !signedIn && isApiError(board.error) && board.error.status === 404 ? (
        <EmptyState
          icon={<Lock className="size-6" aria-hidden="true" />}
          title="This board is private or does not exist"
          description="Sign in with an account that has access to this board."
        />
      ) : (
        <AccessProblem error={board.error} what="Board" />
      );
    return signedIn ? <AppShell>{content}</AppShell> : <GuestFrame>{content}</GuestFrame>;
  }

  const view = (
    <BoardView board={board.data} signedIn={signedIn} userId={userId} workspace={workspace.data} />
  );
  if (!signedIn) return <GuestFrame>{view}</GuestFrame>;
  return (
    <AppShell
      fitViewport
      workspaceId={workspace.data?.id}
      sidebar={workspace.data && <WorkspaceSidebar workspace={workspace.data} />}
    >
      {view}
    </AppShell>
  );
}
