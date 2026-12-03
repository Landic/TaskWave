import { FolderPlus, Star } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

import { useCurrentUser } from '@/features/auth/sessionStore';
import { useFavoriteBoards, useSharedBoards } from '@/features/boards/api';
import { BoardGrid, BoardTile } from '@/features/boards/BoardTile';
import { useWorkspaces } from '@/features/workspaces/api';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import {
  TileSkeletons,
  WorkspaceBoardsSection,
} from '@/features/workspaces/WorkspaceBoardsSection';
import { Button } from '@/shared/ui/Button';
import { EmptyState, ErrorState } from '@/shared/ui/EmptyState';
import { Skeleton } from '@/shared/ui/Skeleton';

function FavoritesSection() {
  const favorites = useFavoriteBoards();
  if (!favorites.data?.length) return null;
  return (
    <section aria-labelledby="favorites-heading" className="flex flex-col gap-4">
      <h2 id="favorites-heading" className="flex items-center gap-2 text-lg font-semibold">
        <Star className="size-5 fill-amber-400 text-amber-400" aria-hidden="true" />
        Favorite boards
      </h2>
      <BoardGrid>
        {favorites.data.map((board) => (
          <BoardTile key={board.id} board={board} showWorkspace />
        ))}
      </BoardGrid>
    </section>
  );
}

function SharedSection() {
  const shared = useSharedBoards();
  if (!shared.data?.length) return null;
  return (
    <section aria-labelledby="shared-heading" className="flex flex-col gap-4">
      <h2 id="shared-heading" className="text-lg font-semibold">
        Shared with you
      </h2>
      <BoardGrid>
        {shared.data.map((board) => (
          <BoardTile key={board.id} board={board} showWorkspace />
        ))}
      </BoardGrid>
    </section>
  );
}

/** Home page (mockup page 2): favorites, then every workspace with its boards. */
export function HomePage() {
  const user = useCurrentUser();
  const firstName = user.name.split(/\s+/)[0];
  const workspaces = useWorkspaces();
  const openWorkspace = useCreateDialogs((state) => state.openWorkspace);

  useEffect(() => {
    document.title = 'Home · TaskWave';
  }, []);

  let content: ReactNode;
  if (workspaces.isPending) {
    content = (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading workspaces">
        <Skeleton className="h-9 w-64" />
        <TileSkeletons />
      </div>
    );
  } else if (workspaces.isError) {
    content = <ErrorState onRetry={() => void workspaces.refetch()} />;
  } else if (workspaces.data.length === 0) {
    content = (
      <EmptyState
        icon={<FolderPlus className="size-6" aria-hidden="true" />}
        title="No workspaces yet"
        description="Create a workspace to start adding boards."
        action={<Button onClick={openWorkspace}>Create workspace</Button>}
      />
    );
  } else {
    content = workspaces.data.map((workspace) => (
      <WorkspaceBoardsSection key={workspace.id} workspace={workspace} />
    ));
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hi, {firstName}</h1>
          <p className="text-slate-600 dark:text-slate-400">Your workspaces and boards.</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="h-9"
          onClick={openWorkspace}
          leftIcon={<FolderPlus className="size-4" aria-hidden="true" />}
        >
          New workspace
        </Button>
      </div>
      <FavoritesSection />
      {content}
      <SharedSection />
    </div>
  );
}
