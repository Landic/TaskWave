import { createBrowserRouter, type RouteObject } from 'react-router-dom';

import { RootLayout } from '@/app/RootLayout';
import { GuestOnly, RequireAuth } from '@/features/auth/RouteGuards';
import { AuthPage } from '@/pages/AuthPage';
import { BoardPage } from '@/pages/BoardPage';
import { ForbiddenPage } from '@/pages/ForbiddenPage';
import { HomePage } from '@/pages/HomePage';
import { InvitePage } from '@/pages/InvitePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { RouteErrorPage } from '@/pages/RouteErrorPage';
import { MembersPage } from '@/pages/workspace/MembersPage';
import { WorkspaceBoardsPage } from '@/pages/workspace/WorkspaceBoardsPage';
import { WorkspaceLayout } from '@/pages/workspace/WorkspaceLayout';
import { WorkspaceSettingsPage } from '@/pages/workspace/WorkspaceSettingsPage';
import { AppShell } from '@/widgets/app-shell/AppShell';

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
              { path: '/settings/profile', element: <ProfilePage /> },
            ],
          },
          {
            path: '/workspaces/:workspaceId',
            element: <WorkspaceLayout />,
            children: [
              { index: true, element: <WorkspaceBoardsPage /> },
              { path: 'members', element: <MembersPage /> },
              { path: 'settings', element: <WorkspaceSettingsPage /> },
            ],
          },
        ],
      },
      // Public: anonymous visitors can open public boards and invitation previews
      {
        path: '/boards/:boardId',
        element: <BoardPage />,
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
