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

/** Temporary scaffold start page — replaced by the real home page in T06. */
export function HomePage() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });

  let statusText = 'Checking API…';
  if (health.isError) statusText = 'API is unavailable';
  else if (health.data) statusText = health.data.status === 'ok' ? 'API is up' : 'API: degraded';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <Logo />
      <p className="text-slate-600 dark:text-slate-400">Your team's tasks on one board</p>
      <p role="status" className="text-sm font-medium">
        {statusText}
      </p>
    </main>
  );
}
