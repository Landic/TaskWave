import { LayoutGrid } from 'lucide-react';
import { useEffect } from 'react';

import { useCurrentUser } from '@/features/auth/sessionStore';
import { EmptyState } from '@/shared/ui/EmptyState';

/** Home page; workspaces and boards are added with the workspaces feature. */
export function HomePage() {
  const user = useCurrentUser();
  const firstName = user.name.split(/\s+/)[0];

  useEffect(() => {
    document.title = 'Home · TaskWave';
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Hi, {firstName}</h1>
        <p className="text-slate-600 dark:text-slate-400">Your workspaces and boards live here.</p>
      </div>
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-ink-600">
        <EmptyState
          icon={<LayoutGrid className="size-6" aria-hidden="true" />}
          title="No boards yet"
          description="Boards you create or are invited to will appear here."
        />
      </div>
    </div>
  );
}
