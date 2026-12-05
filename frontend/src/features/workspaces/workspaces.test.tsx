import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { useSessionStore } from '@/features/auth/sessionStore';
import { parseInvitationToken } from '@/features/workspaces/invitationToken';
import type { Board, InvitationPreview, Workspace } from '@/shared/api/types';
import {
  apiError,
  makeBoard,
  makeBoardDetail,
  makeMember,
  personalWorkspace,
  signedInRefresh,
  teamWorkspace,
  testUser,
  tokenResponse,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const API = '*/api/v1';

/** A signed-in user with the given workspaces and boards (boards are mutable for favorites). */
function useWorkspaceApi(workspaces: Workspace[], boards: Board[]) {
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json(workspaces)),
    http.get(`${API}/workspaces/:id`, ({ params }) => {
      const workspace = workspaces.find((w) => w.id === params.id);
      return workspace
        ? HttpResponse.json(workspace)
        : apiError(404, 'workspace_not_found', 'Workspace not found');
    }),
    http.get(`${API}/workspaces/:id/boards`, ({ params, request }) => {
      const archived = new URL(request.url).searchParams.get('archived') === 'true';
      return HttpResponse.json(
        boards.filter((b) => b.workspace_id === params.id && b.is_archived === archived),
      );
    }),
    http.get(`${API}/boards/favorites`, () =>
      HttpResponse.json(boards.filter((b) => b.is_favorite && !b.is_archived)),
    ),
    http.get(`${API}/boards/shared`, () => HttpResponse.json([])),
    http.get(`${API}/boards/:id`, ({ params }) => {
      const board = boards.find((b) => b.id === params.id);
      return board
        ? HttpResponse.json(makeBoardDetail(board))
        : apiError(404, 'board_not_found', 'Board not found');
    }),
  );
}

describe('home page', () => {
  it('lists favorites and every workspace with its boards', async () => {
    const viewerWorkspace = {
      ...teamWorkspace,
      id: 'ws-viewer',
      name: 'Clients',
      my_role: 'viewer' as const,
    };
    useWorkspaceApi(
      [teamWorkspace, viewerWorkspace, personalWorkspace],
      [
        makeBoard({ is_favorite: true, cards_count: 12 }),
        makeBoard({ id: 'b-2', title: 'Design', is_public: true }),
        makeBoard({ id: 'b-3', title: 'Old board', is_archived: true }),
        makeBoard({
          id: 'b-4',
          title: 'Client portal',
          workspace_id: 'ws-viewer',
          my_role: 'viewer',
          can_manage: false,
        }),
      ],
    );
    renderRoutes(routes, '/');

    const favorites = await screen.findByRole('region', { name: 'Favorite boards' });
    expect(within(favorites).getByRole('link', { name: /TaskWave development/ })).toHaveAttribute(
      'href',
      '/boards/b0a1d000-0000-4000-8000-000000000001',
    );

    const team = screen.getByRole('region', { name: 'Diploma Team' });
    expect(within(team).getByText(/3 members/)).toBeInTheDocument();
    expect(await within(team).findByText('Private · 12 cards')).toBeInTheDocument();
    expect(within(team).getByText('Public · 0 cards')).toBeInTheDocument();
    expect(await within(team).findByRole('link', { name: /Design/ })).toBeInTheDocument();
    expect(within(team).getByRole('button', { name: 'Create board' })).toBeInTheDocument();
    expect(
      within(team).getByRole('button', { name: 'Invite to Diploma Team' }),
    ).toBeInTheDocument();
    expect(
      await within(team).findByRole('button', { name: 'Archived boards (1)' }),
    ).toBeInTheDocument();

    // Viewers can't create boards or invite
    const clients = screen.getByRole('region', { name: 'Clients' });
    expect(await within(clients).findByRole('link', { name: /Client portal/ })).toBeInTheDocument();
    expect(within(clients).queryByRole('button', { name: 'Create board' })).not.toBeInTheDocument();
    expect(within(clients).queryByRole('button', { name: /Invite/ })).not.toBeInTheDocument();

    // The personal workspace has no members/invite actions
    const personal = screen.getByRole('region', { name: 'Personal' });
    expect(within(personal).getByText(/only you/)).toBeInTheDocument();
    expect(within(personal).queryByRole('link', { name: /Members/ })).not.toBeInTheDocument();
  });

  it('stars a board optimistically and rolls back on failure', async () => {
    const user = userEvent.setup();
    const roadmap = makeBoard({ title: 'Roadmap' });
    const boards = [roadmap];
    useWorkspaceApi([teamWorkspace], boards);
    server.use(
      http.put(`${API}/boards/:id/favorite`, () => {
        boards[0] = { ...roadmap, is_favorite: true };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(routes, '/');

    const star = await screen.findByRole('button', { name: 'Add to favorites: Roadmap' });
    await user.click(star);
    expect(await screen.findByRole('region', { name: 'Favorite boards' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Remove from favorites: Roadmap' })[0],
    ).toHaveAttribute('aria-pressed', 'true');

    // Failure: the star goes back and an error toast appears
    server.use(
      http.delete(`${API}/boards/:id/favorite`, () => apiError(500, 'internal_error', 'Error')),
    );
    const starred = await screen.findAllByRole('button', {
      name: 'Remove from favorites: Roadmap',
    });
    await user.click(starred[0] as HTMLElement);
    expect(
      await screen.findByText('Could not update favorites. Please try again.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: 'Remove from favorites: Roadmap' })[0],
      ).toHaveAttribute('aria-pressed', 'true'),
    );
  });

  it('creates a board from the header menu and opens it', async () => {
    const user = userEvent.setup();
    const boards: Board[] = [];
    useWorkspaceApi([teamWorkspace], boards);
    let body: unknown;
    server.use(
      http.post(`${API}/workspaces/:id/boards`, async ({ request }) => {
        body = await request.json();
        const board = makeBoard({ id: 'b-new', title: 'Launch plan', is_public: true });
        boards.push(board);
        return HttpResponse.json(board, { status: 201 });
      }),
    );
    renderRoutes(routes, '/');

    await screen.findByRole('region', { name: 'Diploma Team' });
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('menuitem', { name: 'Board' }));

    const dialog = await screen.findByRole('dialog', { name: 'Create board' });
    await user.click(within(dialog).getByRole('button', { name: 'Create board' }));
    expect(await within(dialog).findByText('Enter a board title')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Title'), 'Launch plan');
    await user.click(within(dialog).getByRole('radio', { name: 'Green' }));
    await user.click(within(dialog).getByRole('radio', { name: /Public/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Create board' }));

    expect(
      await screen.findByRole('heading', { name: 'Launch plan', level: 1 }),
    ).toBeInTheDocument();
    expect(body).toEqual({
      title: 'Launch plan',
      description: '',
      background: 'color:#1F8A5B',
      is_public: true,
    });
  });

  it('takes the first workspace when the form opened before the workspaces arrived', async () => {
    const user = userEvent.setup();
    useWorkspaceApi([], []);
    let release = () => {};
    const loaded = new Promise<void>((resolve) => {
      release = resolve;
    });
    let workspaceId: unknown;
    server.use(
      http.get(`${API}/workspaces`, async () => {
        await loaded;
        return HttpResponse.json([personalWorkspace]);
      }),
      http.post(`${API}/workspaces/:id/boards`, ({ params }) => {
        workspaceId = params.id;
        return HttpResponse.json(makeBoard({ id: 'b-new', title: 'Early' }), { status: 201 });
      }),
    );
    renderRoutes(routes, '/');

    await user.click(await screen.findByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('menuitem', { name: 'Board' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create board' });
    // Nothing to create in yet
    expect(within(dialog).getByRole('button', { name: /Create board/ })).toBeDisabled();
    release();
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Workspace')).toHaveValue(personalWorkspace.id),
    );
    await user.type(within(dialog).getByLabelText('Title'), 'Early');
    await user.click(within(dialog).getByRole('button', { name: 'Create board' }));
    await waitFor(() => expect(workspaceId).toBe(personalWorkspace.id));
  });
});

describe('members page', () => {
  it('changes a member role and hides controls the actor may not use', async () => {
    const user = userEvent.setup();
    const admin = { ...teamWorkspace, my_role: 'admin' as const };
    useWorkspaceApi([admin], []);
    const owner = { ...testUser, id: 'u-owner', name: 'Olga Owner', email: 'olga@example.com' };
    const max = { ...testUser, id: 'u-max', name: 'Max Petrov', email: 'max@example.com' };
    let patched: unknown;
    server.use(
      http.get(`${API}/workspaces/:id/members`, () =>
        HttpResponse.json([
          makeMember(owner, 'owner'),
          makeMember(testUser, 'admin'),
          makeMember(max, 'member'),
        ]),
      ),
      http.patch(`${API}/workspaces/:id/members/:userId`, async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json(makeMember(max, 'viewer'));
      }),
    );
    renderRoutes(routes, `/workspaces/${teamWorkspace.id}/members`);

    const select = await screen.findByRole('combobox', { name: 'Role of Max Petrov' });
    // An admin can't hand out the owner role
    expect(within(select).queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();
    await user.selectOptions(select, 'viewer');
    await waitFor(() => expect(patched).toEqual({ role: 'viewer' }));
    expect(await screen.findByText('Max Petrov is now Viewer')).toBeInTheDocument();

    // The owner outranks an admin: no role select, no remove button
    expect(screen.queryByRole('combobox', { name: 'Role of Olga Owner' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Olga Owner' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave workspace' })).toBeInTheDocument();
    // Sidebar navigation of the workspace
    expect(screen.getAllByRole('link', { name: 'Members' })[0]).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows not found for a workspace the user cannot see', async () => {
    useWorkspaceApi([teamWorkspace], []);
    renderRoutes(routes, '/workspaces/unknown-id');

    expect(await screen.findByRole('heading', { name: 'Workspace not found' })).toBeInTheDocument();
  });
});

describe('invitation page', () => {
  const preview: InvitationPreview = {
    workspace: { id: teamWorkspace.id, name: teamWorkspace.name },
    role: 'member',
    invited_by: 'Olga Owner',
    email: null,
    expires_at: '2026-12-10T10:00:00Z',
  };

  it('asks anonymous visitors to sign in', async () => {
    server.use(http.get(`${API}/invitations/:token`, () => HttpResponse.json(preview)));
    renderRoutes(routes, '/invite/tok-123');

    expect(await screen.findByRole('heading', { name: 'Join Diploma Team' })).toBeInTheDocument();
    expect(screen.getByText(/Olga Owner invited you/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in to accept' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('lets a signed-in user join and opens the workspace', async () => {
    const user = userEvent.setup();
    useWorkspaceApi([teamWorkspace], []);
    server.use(
      http.get(`${API}/invitations/:token`, () => HttpResponse.json(preview)),
      http.post(`${API}/invitations/:token/accept`, () => HttpResponse.json(teamWorkspace)),
    );
    renderRoutes(routes, '/invite/tok-123');

    await user.click(await screen.findByRole('button', { name: 'Join workspace' }));

    expect(
      await screen.findByRole('heading', { name: 'Diploma Team', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText('Welcome to Diploma Team!')).toBeInTheDocument();
  });

  it('explains an expired invitation', async () => {
    server.use(
      http.get(`${API}/invitations/:token`, () =>
        apiError(410, 'invitation_expired', 'Invitation expired'),
      ),
    );
    renderRoutes(routes, '/invite/tok-old');

    expect(
      await screen.findByText('This invitation has expired. Ask for a new one.'),
    ).toBeInTheDocument();
  });

  it('parses pasted invitation links', () => {
    expect(parseInvitationToken('http://localhost:5173/invite/AbC_12-x')).toBe('AbC_12-x');
    expect(parseInvitationToken('  abcdefghijklmnopqrstu  ')).toBe('abcdefghijklmnopqrstu');
    expect(parseInvitationToken('hello')).toBeNull();
  });
});

describe('board page', () => {
  it('opens a public board without an account', async () => {
    server.use(
      http.get(`${API}/boards/:id`, () =>
        HttpResponse.json(
          makeBoardDetail(
            makeBoard({
              title: 'Open roadmap',
              is_public: true,
              my_role: 'viewer',
              can_manage: false,
            }),
          ),
        ),
      ),
    );
    renderRoutes(routes, '/boards/b-1');

    expect(await screen.findByRole('heading', { name: 'Open roadmap' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /favorites/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Board menu' })).not.toBeInTheDocument();
  });

  it('archives a board from the board menu', async () => {
    const user = userEvent.setup();
    const sprint = makeBoard({ title: 'Sprint 1' });
    const boards = [sprint];
    useWorkspaceApi([teamWorkspace], boards);
    server.use(
      http.patch(`${API}/boards/:id`, async ({ request }) => {
        const changes = (await request.json()) as Partial<Board>;
        boards[0] = { ...sprint, ...changes };
        return HttpResponse.json(boards[0]);
      }),
    );
    renderRoutes(routes, `/boards/${sprint.id}`);

    await user.click(await screen.findByRole('button', { name: 'Board menu' }));
    await user.click(screen.getByRole('menuitem', { name: 'Archive board' }));

    expect(await screen.findByText(/This board is archived/)).toBeInTheDocument();
    expect(screen.getByText('"Sprint 1" archived')).toBeInTheDocument();
  });
});

describe('profile page', () => {
  it('updates the name and changes the password', async () => {
    const user = userEvent.setup();
    useWorkspaceApi([teamWorkspace], []);
    server.use(
      http.patch(`${API}/users/me`, async ({ request }) => {
        const { name } = (await request.json()) as { name: string };
        return HttpResponse.json({ ...testUser, name });
      }),
      http.post(`${API}/auth/password`, async ({ request }) => {
        const body = (await request.json()) as { current_password: string };
        return body.current_password === 'right-pass1'
          ? HttpResponse.json(tokenResponse('access-2'))
          : apiError(400, 'invalid_password', 'Current password is incorrect');
      }),
    );
    renderRoutes(routes, '/settings/profile');

    const name = await screen.findByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Anna Smirnova');
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0] as HTMLElement);
    expect(await screen.findByText('Profile updated')).toBeInTheDocument();
    expect(useSessionStore.getState().user?.name).toBe('Anna Smirnova');

    await user.type(screen.getByLabelText('Current password'), 'wrong-pass1');
    await user.type(screen.getByLabelText('New password'), 'new-pass42');
    await user.type(screen.getByLabelText('Repeat new password'), 'new-pass43');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Repeat new password'));
    await user.type(screen.getByLabelText('Repeat new password'), 'new-pass42');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Current password'));
    await user.type(screen.getByLabelText('Current password'), 'right-pass1');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(
      await screen.findByText('Password changed. Other devices were signed out.'),
    ).toBeInTheDocument();
    expect(useSessionStore.getState().accessToken).toBe('access-2');
  });
});
