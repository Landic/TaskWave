import { create } from 'zustand';

import type { User } from '@/shared/api/types';

/** unknown — restoring the session on app load; then authenticated or anonymous */
export type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

interface SessionState {
  status: SessionStatus;
  user: User | null;
  /** Access token lives only in memory; the refresh token is an httpOnly cookie */
  accessToken: string | null;
  setSession: (accessToken: string, user: User) => void;
  setUser: (user: User) => void;
  clear: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  status: 'unknown',
  user: null,
  accessToken: null,
  setSession: (accessToken, user) => set({ status: 'authenticated', accessToken, user }),
  setUser: (user) => set({ user }),
  clear: () => set({ status: 'anonymous', accessToken: null, user: null }),
}));

/** Signed-in user; use only under RequireAuth. */
export function useCurrentUser(): User {
  const user = useSessionStore((state) => state.user);
  if (!user) throw new Error('useCurrentUser() must be used inside an authenticated route');
  return user;
}
