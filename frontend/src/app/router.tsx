import { createBrowserRouter, type RouteObject } from 'react-router-dom';

import { RootLayout } from '@/app/RootLayout';
import { GuestOnly, RequireAuth } from '@/features/auth/RouteGuards';
import { AuthPage } from '@/pages/AuthPage';
import { ForbiddenPage } from '@/pages/ForbiddenPage';
import { HomePage } from '@/pages/HomePage';
import { InvitePage } from '@/pages/InvitePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { RouteErrorPage } from '@/pages/RouteErrorPage';
import { AppShell } from '@/widgets/app-shell/AppShell';

// Pages behind a click load on demand: the board (drag and drop), workspace pages and the profile.
// Sign-in and the home page stay in the main chunk, they are what opens first.
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: <AuthPage mode="login" /> },
          { path: '/register', element: <AuthPage mode="register" /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <HomePage /> },
              {
                path: '/settings/profile',
                lazy: () =>
                  import('@/pages/ProfilePage').then((module) => ({
                    Component: module.ProfilePage,
                  })),
              },
            ],
          },
          {
            path: '/workspaces/:workspaceId',
            lazy: () =>
              import('@/pages/workspace/WorkspaceLayout').then((module) => ({
                Component: module.WorkspaceLayout,
              })),
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/pages/workspace/WorkspaceBoardsPage').then((module) => ({
                    Component: module.WorkspaceBoardsPage,
                  })),
              },
              {
                path: 'members',
                lazy: () =>
                  import('@/pages/workspace/MembersPage').then((module) => ({
                    Component: module.MembersPage,
                  })),
              },
              {
                path: 'settings',
                lazy: () =>
                  import('@/pages/workspace/WorkspaceSettingsPage').then((module) => ({
                    Component: module.WorkspaceSettingsPage,
                  })),
              },
            ],
          },
        ],
      },
      // Public: anonymous visitors can open public boards and invitation previews
      {
        path: '/boards/:boardId',
        lazy: () => import('@/pages/BoardPage').then((module) => ({ Component: module.BoardPage })),
        // The card window opens over its board, so a card link shows both
        children: [
          {
            path: 'cards/:cardId',
            // The card window (Markdown, editors) loads on first open
            lazy: () =>
              import('@/pages/CardModalRoute').then((module) => ({
                Component: module.CardModalRoute,
              })),
          },
        ],
      },
      {
        path: '/cards/:cardId',
        lazy: () =>
          import('@/pages/CardModalRoute').then((module) => ({ Component: module.CardRedirect })),
      },
      { path: '/invite/:token', element: <InvitePage /> },
      { path: '/403', element: <ForbiddenPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createRouter() {
  return createBrowserRouter(routes);
}
