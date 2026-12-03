import { create } from 'zustand';

type CreateDialog = { kind: 'board'; workspaceId?: string } | { kind: 'workspace' } | null;

interface CreateDialogState {
  dialog: CreateDialog;
  openBoard: (workspaceId?: string) => void;
  openWorkspace: () => void;
  close: () => void;
}

/** "Create board / workspace" dialogs open from the header menu, the home page and the sidebar. */
export const useCreateDialogs = create<CreateDialogState>()((set) => ({
  dialog: null,
  openBoard: (workspaceId) => set({ dialog: { kind: 'board', workspaceId } }),
  openWorkspace: () => set({ dialog: { kind: 'workspace' } }),
  close: () => set({ dialog: null }),
}));
