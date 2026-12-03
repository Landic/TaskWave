import { useOutletContext } from 'react-router-dom';

import type { Workspace } from '@/shared/api/types';

export interface WorkspaceContext {
  workspace: Workspace;
}

/** The workspace loaded by WorkspaceLayout. */
export function useWorkspaceContext(): WorkspaceContext {
  return useOutletContext<WorkspaceContext>();
}
