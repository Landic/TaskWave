import { clsx } from 'clsx';
import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { LoginForm } from '@/features/auth/LoginForm';
import { RegisterForm } from '@/features/auth/RegisterForm';
import { PASSWORD_MIN_LENGTH } from '@/features/auth/schemas';
import { InviteLinkButton } from '@/features/workspaces/InviteLinkDialog';
import { Logo } from '@/shared/ui/Logo';
import { Tabs } from '@/shared/ui/Tabs';

type AuthMode = 'login' | 'register';

const COPY: Record<AuthMode, { title: string; subtitle: string; documentTitle: string }> = {
  login: {
    title: 'Welcome back',
    subtitle: 'Sign in to open your boards.',
    documentTitle: 'Sign in · TaskWave',
  },
  register: {
    title: 'Create an account',
    subtitle: 'Start organizing your team’s work in a minute.',
    documentTitle: 'Sign up · TaskWave',
  },
};

const PANEL_ID = 'auth-panel';

/** Miniature board on the promo panel (mockup page 1). */
function BoardPreview() {
  const columns = [
    { title: 'To do', cards: 2, active: -1 },
    { title: 'In progress', cards: 1, active: 0 },
    { title: 'Done', cards: 3, active: -1 },
  ];
  return (
    <div
      className="grid w-full max-w-lg grid-cols-3 gap-3 rounded-2xl bg-white/15 p-4"
      aria-hidden="true"
    >
      {columns.map((column) => (
        <div key={column.title} className="flex min-h-32 flex-col gap-2 rounded-xl bg-white p-2.5">
          <span className="text-xs font-semibold text-slate-800">{column.title}</span>
          {Array.from({ length: column.cards }, (_, index) => (
            <span
              key={index}
              className={clsx(
                'h-6 rounded-md bg-slate-100',
                index === column.active && 'border-2 border-amber-300 bg-white',
              )}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const copy = COPY[mode];

  useEffect(() => {
    document.title = copy.documentTitle;
  }, [copy.documentTitle]);

  // Keep the "return to" location when switching between the tabs
  const switchMode = (next: AuthMode) =>
    navigate(next === 'login' ? '/login' : '/register', { replace: true, state: location.state });

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="hidden flex-col justify-between bg-primary-600 p-12 text-white lg:flex xl:p-16">
        <Logo className="[&_path]:stroke-primary-600 [&_rect]:fill-white" />
        <div className="flex flex-col gap-8">
          <div className="flex max-w-xl flex-col gap-4">
            <h1 className="text-5xl leading-tight font-bold tracking-tight">
              Your team’s tasks on one board
            </h1>
            <p className="text-lg text-white/85">
              Columns, cards and drag and drop. Teammates’ changes appear instantly, without
              reloading the page.
            </p>
          </div>
          <BoardPreview />
        </div>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="flex w-full max-w-md flex-col gap-6">
          <Logo className="self-center lg:hidden" />
          <Tabs
            label="Sign in or sign up"
            value={mode}
            onChange={switchMode}
            items={[
              { value: 'login', label: 'Sign in', panelId: PANEL_ID },
              { value: 'register', label: 'Sign up', panelId: PANEL_ID },
            ]}
          />
          <section
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={`tab-${mode}`}
            className="flex flex-col gap-6"
          >
            <div className="flex flex-col gap-1.5">
              <h2 className="text-3xl font-bold tracking-tight">{copy.title}</h2>
              <p className="text-slate-600 dark:text-slate-400">{copy.subtitle}</p>
            </div>
            {mode === 'login' ? <LoginForm /> : <RegisterForm />}
            {mode === 'login' && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
                  <span className="h-px flex-1 bg-slate-200 dark:bg-ink-700" />
                  or
                  <span className="h-px flex-1 bg-slate-200 dark:bg-ink-700" />
                </div>
                <InviteLinkButton />
              </div>
            )}
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login' ? (
                <>
                  No account?{' '}
                  <Link
                    to="/register"
                    replace
                    state={location.state}
                    className="font-medium text-primary-600 hover:underline dark:text-primary-300"
                  >
                    Sign up
                  </Link>{' '}
                  — you only need an email and a password of at least {PASSWORD_MIN_LENGTH}{' '}
                  characters.
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <Link
                    to="/login"
                    replace
                    state={location.state}
                    className="font-medium text-primary-600 hover:underline dark:text-primary-300"
                  >
                    Sign in
                  </Link>
                </>
              )}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
