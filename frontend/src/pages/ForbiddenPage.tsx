import { StatusPage } from '@/pages/StatusPage';

export function ForbiddenPage() {
  return (
    <StatusPage
      code="403"
      title="No access"
      description="You don’t have permission to view this page. Ask a workspace owner or admin to invite you."
    />
  );
}
