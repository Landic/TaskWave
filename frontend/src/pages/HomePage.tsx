import { useQuery } from '@tanstack/react-query';

import { Logo } from '@/shared/ui/Logo';

interface HealthStatus {
  status: 'ok' | 'error';
  database: 'ok' | 'error';
  redis: 'ok' | 'error';
}

async function fetchHealth(): Promise<HealthStatus> {
  const response = await fetch('/health');
  return (await response.json()) as HealthStatus;
}

/** Временная стартовая страница каркаса — заменяется главной в T06. */
export function HomePage() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });

  let statusText = 'Проверяем API…';
  if (health.isError) statusText = 'API недоступен';
  else if (health.data)
    statusText = health.data.status === 'ok' ? 'API работает' : 'API: есть сбои';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <Logo />
      <p className="text-slate-600 dark:text-slate-400">Задачи команды на одной доске</p>
      <p role="status" className="text-sm font-medium">
        {statusText}
      </p>
    </main>
  );
}
