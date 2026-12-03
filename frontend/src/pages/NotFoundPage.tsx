import { StatusPage } from '@/pages/StatusPage';

export function NotFoundPage() {
  return (
    <StatusPage
      code="404"
      title="Page not found"
      description="The link may be outdated or the page was removed."
    />
  );
}
