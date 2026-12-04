import { Outlet } from 'react-router-dom';

import { useSessionBootstrap } from '@/features/auth/session';
import { useUserSocket } from '@/features/notifications/useUserSocket';
import { useApplyTheme } from '@/shared/lib/theme';
import { Toaster } from '@/shared/ui/Toaster';

/** Root of all routes: theme, session restore, live notifications and the toast stack. */
export function RootLayout() {
  useApplyTheme();
  useSessionBootstrap();
  useUserSocket();

  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
}
