import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

import { NotFoundPage } from '@/pages/NotFoundPage';
import { StatusPage } from '@/pages/StatusPage';
import { Button } from '@/shared/ui/Button';

/** Router-level error boundary: rendering errors and failed route loads end up here. */
export function RouteErrorPage() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  if (import.meta.env.DEV) console.error(error);

  return (
    <StatusPage
      code="Error"
      title="Something went wrong"
      description="An unexpected error occurred. Reload the page — if it keeps happening, try again later."
      action={<Button onClick={() => window.location.reload()}>Reload page</Button>}
    />
  );
}
