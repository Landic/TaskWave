import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-3xl font-bold">Страница не найдена</h1>
      <p className="text-slate-600 dark:text-slate-400">
        Возможно, ссылка устарела или была удалена.
      </p>
      <Link to="/" className="font-medium text-primary-600 hover:underline">
        На главную
      </Link>
    </main>
  );
}
