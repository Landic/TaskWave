import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="text-slate-600 dark:text-slate-400">
        The link may be outdated or the page was removed.
      </p>
      <Link to="/" className="font-medium text-primary-600 hover:underline">
        Go to home page
      </Link>
    </main>
  );
}
