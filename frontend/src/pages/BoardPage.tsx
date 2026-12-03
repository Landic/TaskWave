import {
  Archive,
  ArchiveRestore,
  Globe,
  Lock,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { useSessionStore } from '@/features/auth/sessionStore';
import { useBoard, useDeleteBoard, useToggleFavorite, useUpdateBoard } from '@/features/boards/api';
import { BoardFormModal } from '@/features/boards/BoardFormModal';
import { useWorkspace } from '@/features/workspaces/api';
import { WorkspaceSidebar } from '@/features/workspaces/WorkspaceSidebar';
import { AccessProblem } from '@/pages/workspace/WorkspaceLayout';
import { isApiError } from '@/shared/api/errors';
import type { Board } from '@/shared/api/types';
import { backgroundStyle } from '@/shared/lib/boardBackground';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Logo } from '@/shared/ui/Logo';
import { FullPageSpinner } from '@/shared/ui/Spinner';
import { toast } from '@/shared/ui/toast';
import { AppShell } from '@/widgets/app-shell/AppShell';
import { ThemeToggle } from '@/widgets/app-shell/HeaderActions';

const glassButton =
  'inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-medium text-white transition-colors hover:bg-white/25';

function BoardMenu({ board }: { board: Board }) {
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

function BoardView({ board, signedIn }: { board: Board; signedIn: boolean }) {
  const toggleFavorite = useToggleFavorite();
  const VisibilityIcon = board.is_public ? Globe : Lock;

  useEffect(() => {
    document.title = `${board.title} · TaskWave`;
  }, [board.title]);

  return (
    <div
      style={backgroundStyle(board.background)}
      className="flex min-h-full flex-1 flex-col text-white"
    >
      <div className="flex flex-wrap items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6">
        <h1 className="mr-1 min-w-0 truncate text-xl font-bold sm:text-2xl">{board.title}</h1>
        {signedIn && (
          <button
            type="button"
            aria-pressed={board.is_favorite}
            aria-label={board.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={() => toggleFavorite.mutate({ board, favorite: !board.is_favorite })}
            className={glassButton}
          >
            <Star
              className={board.is_favorite ? 'size-4 fill-amber-400 text-amber-400' : 'size-4'}
              aria-hidden="true"
            />
          </button>
        )}
        <span className={`${glassButton} pointer-events-none`}>
          <VisibilityIcon className="size-4" aria-hidden="true" />
          {board.is_public ? 'Public' : 'Private'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {board.can_manage && <BoardMenu board={board} />}
        </div>
      </div>

      {board.is_archived && (
        <p
          role="status"
          className="mx-4 rounded-lg bg-amber-100 px-4 py-2.5 text-sm font-medium text-amber-900 sm:mx-6"
        >
          This board is archived. It is hidden from the workspace and read-only.
        </p>
      )}
      {board.description && (
        <p className="max-w-3xl px-4 text-sm text-white/85 sm:px-6">{board.description}</p>
      )}

      <div className="flex flex-1 items-start p-4 sm:p-6">
        <div className="w-full max-w-md rounded-xl bg-white/90 text-slate-900 shadow-sm dark:bg-ink-900/90 dark:text-slate-100">
          <EmptyState
            className="py-8"
            title="No lists yet"
            description="Lists and cards for this board will appear here."
          />
        </div>
      </div>
    </div>
  );
}

function GuestFrame({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-5 dark:border-ink-700 dark:bg-ink-900">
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
      <main id="main-content" className="flex flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}

/** /boards/:boardId — members see the workspace shell; public boards open without an account. */
export function BoardPage() {
  const { boardId = '' } = useParams();
  const status = useSessionStore((state) => state.status);
  const signedIn = status === 'authenticated';
  const board = useBoard(boardId, status !== 'unknown');
  // Only workspace members get the sidebar; board guests and anonymous visitors do not
  const workspace = useWorkspace(signedIn ? board.data?.workspace_id : undefined);

  if (status === 'unknown' || board.isPending) return <FullPageSpinner />;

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

  const view = <BoardView board={board.data} signedIn={signedIn} />;
  if (!signedIn) return <GuestFrame>{view}</GuestFrame>;
  return (
    <AppShell
      workspaceId={workspace.data?.id}
      sidebar={workspace.data && <WorkspaceSidebar workspace={workspace.data} />}
    >
      {view}
    </AppShell>
  );
}
