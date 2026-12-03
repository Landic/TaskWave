import { WorkspaceBoardsSection } from '@/features/workspaces/WorkspaceBoardsSection';
import { useWorkspaceContext } from '@/pages/workspace/workspaceContext';

export function WorkspaceBoardsPage() {
  const { workspace } = useWorkspaceContext();
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
      <WorkspaceBoardsSection workspace={workspace} headingLevel={1} />
    </div>
  );
}
