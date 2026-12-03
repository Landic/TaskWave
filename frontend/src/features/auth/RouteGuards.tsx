import { Navigate, Outlet, useLocation, type Location } from 'react-router-dom';

import { useSessionStore } from '@/features/auth/sessionStore';
import { FullPageSpinner } from '@/shared/ui/Spinner';

export interface RedirectState {
  from?: Location;
}

/** Pages for signed-in users; guests go to /login and come back afterwards. */
export function RequireAuth() {
  const status = useSessionStore((state) => state.status);
  const location = useLocation();

  if (status === 'unknown') return <FullPageSpinner />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location } satisfies RedirectState} />;
  }
  return <Outlet />;
}

/** Sign-in pages: signed-in users are sent to where they came from (or home). */
export function GuestOnly() {
  const status = useSessionStore((state) => state.status);
  const location = useLocation();

  if (status === 'unknown') return <FullPageSpinner />;
  if (status === 'authenticated') {
    const from = (location.state as RedirectState | null)?.from;
    const target = from ? `${from.pathname}${from.search}${from.hash}` : '/';
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}
