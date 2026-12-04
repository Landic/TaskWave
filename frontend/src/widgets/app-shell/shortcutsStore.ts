import { create } from 'zustand';

/** Opened by "?" and from the account menu. */
export const useShortcutsDialog = create<{ open: boolean; setOpen: (open: boolean) => void }>()(
  (set) => ({ open: false, setOpen: (open) => set({ open }) }),
);
