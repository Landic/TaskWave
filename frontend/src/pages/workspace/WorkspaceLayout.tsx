import { FolderX, Lock } from 'lucide-react';
import { useEffect } from 'react';
import { Link, Outlet, useParams } from 'react-router-dom';

import { useWorkspace } from '@/features/workspaces/api';
import { WorkspaceSidebar } from '@/features/workspaces/WorkspaceSidebar';
import type { WorkspaceContext } from '@/pages/workspace/workspaceContext';
import { isApiError } from '@/shared/api/errors';
import { EmptyState, ErrorState } from '@/shared/ui/EmptyState';
import { FullPageSpinner } from '@/shared/ui/Spinner';
import { AppShell } from '@/widgets/app-shell/AppShell';

export function AccessProblem({ error, what }: { error: unknown; what: string }) {
  const home = (
    <Link to="/" className="font-medium text-primary-600 hover:underline dark:text-primary-300">
      Go to home page
    </Link>
  );
  if (isApiError(error) && error.status === 404) {
    return (
      <EmptyState
        icon={<FolderX className="size-6" aria-hidden="true" />}
        title={`${what} not found`}
        description="It may have been deleted, or the link is wrong."
        action={home}
      />
    );
  }
  if (isApiError(error) && error.status === 403) {
    return (
      <EmptyState
        icon={<Lock className="size-6" aria-hidden="true" />}
        title="No access"
        description={`You are not a member of this ${what.toLowerCase()}. Ask an admin to invite you.`}
        action={home}
      />
    );
  }
  return <ErrorState />;
}

/** /workspaces/:workspaceId/* — shell with the workspace sidebar. */
export function WorkspaceLayout() {
  const { workspaceId = '' } = useParams();
  const workspace = useWorkspace(workspaceId);

  useEffect(() => {
    if (workspace.data) document.title = `${workspace.data.name} · TaskWave`;
  }, [workspace.data]);

  if (workspace.isPending) return <FullPageSpinner />;
  if (workspace.isError) {
    return (
      <AppShell>
        <AccessProblem error={workspace.error} what="Workspace" />
      </AppShell>
    );
  }
  return (
    <AppShell
      workspaceId={workspace.data.id}
      sidebar={<WorkspaceSidebar workspace={workspace.data} />}
    >
      <Outlet context={{ workspace: workspace.data } satisfies WorkspaceContext} />
    </AppShell>
  );
}
