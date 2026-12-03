import { ChevronDown, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useWorkspaces } from '@/features/workspaces/api';
import { useCreateDialogs } from '@/features/workspaces/createDialogStore';
import { WorkspaceIcon } from '@/features/workspaces/WorkspaceIcon';
import { DropdownMenu, type MenuEntry } from '@/shared/ui/DropdownMenu';

/** Header dropdown with the current workspace (mockup page 3). */
export function WorkspaceSwitcher({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const openWorkspace = useCreateDialogs((state) => state.openWorkspace);
  const list = workspaces.data ?? [];
  const current = list.find((workspace) => workspace.id === workspaceId);
  if (!current) return null;

  const items: MenuEntry[] = [
    { kind: 'heading', label: 'Workspaces' },
    ...list.map((workspace): MenuEntry => ({
      kind: 'radio',
      label: workspace.name,
      icon: <WorkspaceIcon workspace={workspace} size="sm" className="size-5 text-xs" />,
      checked: workspace.id === workspaceId,
      onSelect: () => navigate(`/workspaces/${workspace.id}`),
    })),
    { kind: 'separator' },
    { label: 'Create workspace', icon: <Plus className="size-4" />, onSelect: openWorkspace },
  ];

  return (
    <DropdownMenu
      label="Switch workspace"
      align="start"
      items={items}
      className="max-w-72"
      trigger={({ ref, ...props }) => (
        <button
          ref={ref}
          type="button"
          className="hidden h-9 max-w-48 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 md:inline-flex dark:border-ink-600 dark:hover:bg-ink-800"
          {...props}
        >
          <span className="sr-only">Workspace: </span>
          <span className="truncate">{current.name}</span>
          <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
        </button>
      )}
    />
  );
}
