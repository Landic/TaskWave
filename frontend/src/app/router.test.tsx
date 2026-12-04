import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { RootLayout } from '@/app/RootLayout';
import { routes } from '@/app/router';
import { useSessionStore } from '@/features/auth/sessionStore';
import { RouteErrorPage } from '@/pages/RouteErrorPage';
import { signedInRefresh, testUser } from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';
import { AppShell } from '@/widgets/app-shell/AppShell';

describe('router', () => {
  it('renders the 404 page for unknown routes', async () => {
    renderRoutes(routes, '/no-such-page');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to home page' })).toHaveAttribute('href', '/');
  });

  it('renders the 403 page', async () => {
    renderRoutes(routes, '/403');

    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
  });

  it('shows the error page when a route crashes', async () => {
    // React and jsdom log the thrown error; it is expected here
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Broken(): never {
      throw new Error('boom');
    }
    renderRoutes(
      [
        {
          element: <RootLayout />,
          errorElement: <RouteErrorPage />,
          children: [{ path: '/', element: <Broken /> }],
        },
      ],
      '/',
    );

    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
  });
});

describe('app shell', () => {
  it('shows the header controls for a signed-in user', async () => {
    const user = userEvent.setup();
    server.use(signedInRefresh);
    renderRoutes(routes, '/');

    await screen.findByRole('heading', { name: 'Hi, Anna' });
    expect(screen.getByRole('link', { name: 'TaskWave home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('searchbox', { name: 'Search cards' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(
      await within(screen.getByRole('dialog', { name: 'Notifications' })).findByText(
        "You're all caught up",
      ),
    ).toBeInTheDocument();
    // Esc closes it while focus stays on the bell
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveFocus();
  });

  it('opens the sidebar as a drawer and closes it after navigation', async () => {
    const user = userEvent.setup();
    useSessionStore.setState({ status: 'authenticated', user: testUser, accessToken: 'token' });
    const sidebar = (
      <nav aria-label="Workspace">
        <Link to="/boards">All boards</Link>
      </nav>
    );
    renderRoutes(
      [
        {
          element: <AppShell sidebar={sidebar} />,
          children: [
            { path: '/', element: <p>Home content</p> },
            { path: '/boards', element: <p>Boards content</p> },
          ],
        },
      ],
      '/',
    );

    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    const drawer = screen.getByRole('dialog', { name: 'Navigation' });
    expect(drawer).toBeInTheDocument();

    await user.click(screen.getAllByRole('link', { name: 'All boards' }).at(-1) as HTMLElement);

    expect(await screen.findByText('Boards content')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument();
  });
});
