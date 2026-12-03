import { Outlet } from 'react-router-dom';

import { useSessionBootstrap } from '@/features/auth/session';
import { useApplyTheme } from '@/shared/lib/theme';
import { Toaster } from '@/shared/ui/Toaster';

/** Root of all routes: theme, session restore and the toast stack. */
export function RootLayout() {
  useApplyTheme();
  useSessionBootstrap();

  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
}
