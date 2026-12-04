import { Menu } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';

import { NotificationsButton } from '@/features/notifications/NotificationsButton';
import { CreateDialogs } from '@/features/workspaces/CreateDialogs';
import { WorkspaceSwitcher } from '@/features/workspaces/WorkspaceSwitcher';
import { Drawer } from '@/shared/ui/Drawer';
import { IconButton } from '@/shared/ui/IconButton';
import { Logo } from '@/shared/ui/Logo';
import { CreateMenu, ThemeToggle, UserMenu } from '@/widgets/app-shell/HeaderActions';
import { HeaderSearch } from '@/widgets/app-shell/HeaderSearch';
import { KeyboardShortcuts } from '@/widgets/app-shell/KeyboardShortcuts';

interface AppShellProps {
  /** Workspace navigation: a column on desktop, a slide-out drawer on small screens */
  sidebar?: ReactNode;
  /** Page content; defaults to the nested route */
  children?: ReactNode;
  /** Current workspace: preselected in "Create board" */
  workspaceId?: string;
  /** The page fills the viewport and scrolls inside (board pages) */
  fitViewport?: boolean;
}

/** Layout of signed-in pages: header (mockup pages 2–3), optional sidebar and content. */
export function AppShell({ sidebar, children, workspaceId, fitViewport = false }: AppShellProps) {
  const { pathname } = useLocation();
  // The drawer belongs to the page it was opened on: navigating closes it
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;

  return (
    <div className={fitViewport ? 'flex h-dvh flex-col' : 'flex min-h-screen flex-col'}>
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-white px-4 py-2 font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 dark:bg-ink-800"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white dark:border-ink-700 dark:bg-ink-900">
        <div className="relative flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-5">
          {sidebar && (
            <IconButton
              className="lg:hidden"
              label="Open navigation"
              icon={<Menu className="size-5" aria-hidden="true" />}
              onClick={() => setDrawerPath(pathname)}
            />
          )}
          <Link to="/" aria-label="TaskWave home" className="rounded-lg">
            <Logo textClassName="hidden sm:inline" />
          </Link>
          {workspaceId && <WorkspaceSwitcher workspaceId={workspaceId} />}
          <CreateMenu workspaceId={workspaceId} />
          <div className="flex flex-1 items-center justify-end gap-1 sm:gap-2">
            <HeaderSearch />
            <ThemeToggle />
            <NotificationsButton />
            <UserMenu />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {sidebar && (
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white lg:block dark:border-ink-700 dark:bg-ink-900">
            {sidebar}
          </aside>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 flex-col outline-none"
        >
          {children ?? <Outlet />}
        </main>
      </div>

      <CreateDialogs />
      <KeyboardShortcuts />
      {sidebar && (
        <Drawer open={drawerOpen} onClose={() => setDrawerPath(null)} label="Navigation">
          {sidebar}
        </Drawer>
      )}
    </div>
  );
}
