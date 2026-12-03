import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Logo } from '@/shared/ui/Logo';

interface StatusPageProps {
  code: string;
  title: string;
  description: ReactNode;
  action?: ReactNode;
}

/** Full-page message for 404 / 403 / unexpected errors. */
export function StatusPage({ code, title, description, action }: StatusPageProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo withText={false} />
      <p className="text-sm font-semibold tracking-widest text-primary-600 dark:text-primary-300">
        {code}
      </p>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="max-w-md text-slate-600 dark:text-slate-400">{description}</p>
      {action ?? (
        <Link to="/" className="font-medium text-primary-600 hover:underline dark:text-primary-300">
          Go to home page
        </Link>
      )}
    </main>
  );
}
