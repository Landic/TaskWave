import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { InviteModal } from '@/features/workspaces/InviteModal';
import type { Invitation } from '@/shared/api/types';
import { Toaster } from '@/shared/ui/Toaster';
import { apiError, teamWorkspace } from '@/test/fixtures';
import { server } from '@/test/server';

const API = '*/api/v1';

function invitation(overrides: Partial<Invitation> = {}): Invitation {
  return {
    id: 'inv-1',
    workspace_id: teamWorkspace.id,
    email: 'olga@example.com',
    role: 'member',
    expires_at: '2026-12-12T10:00:00Z',
    created_at: '2026-12-05T10:00:00Z',
    token: null,
    url: null,
    ...overrides,
  };
}

function renderModal() {
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <InviteModal workspace={teamWorkspace} onClose={onClose} />
      <Toaster />
    </QueryClientProvider>,
  );
  return {
    onClose,
    dialog: screen.getByRole('dialog', { name: `Invite to ${teamWorkspace.name}` }),
  };
}

/** Invitations API with state; returns the request bodies. */
function useInviteApi(pending: Invitation[] = []) {
  const state = { pending, bodies: [] as unknown[] };
  server.use(
    http.get(`${API}/workspaces/:id/invitations`, () => HttpResponse.json(state.pending)),
    http.post(`${API}/workspaces/:id/members`, async ({ request }) => {
      const body = (await request.json()) as { email: string; role: string };
      state.bodies.push(body);
      if (body.email === 'anna@example.com') {
        return apiError(409, 'already_member', 'Already a member');
      }
      if (body.email === 'boris@example.com') {
        return HttpResponse.json(
          {
            status: 'added',
            member: {
              user: { id: 'u-b', name: 'Boris Petrov', email: body.email, avatar_url: null },
              role: body.role,
              joined_at: '2026-12-05T10:00:00Z',
            },
          },
          { status: 201 },
        );
      }
      const created = invitation({ id: 'inv-new', email: body.email, url: '/invite/tok-1' });
      state.pending = [...state.pending, created];
      return HttpResponse.json({ status: 'invited', invitation: created }, { status: 201 });
    }),
    http.post(`${API}/workspaces/:id/invitations`, async ({ request }) => {
      state.bodies.push(await request.json());
      return HttpResponse.json(
        invitation({ id: 'inv-link', email: null, url: '/invite/tok-link' }),
        {
          status: 201,
        },
      );
    }),
    http.delete(`${API}/workspaces/:id/invitations/:invitationId`, ({ params }) => {
      state.pending = state.pending.filter((item) => item.id !== params.invitationId);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return state;
}

describe('invite modal', () => {
  it('adds an existing user and explains errors', async () => {
    const user = userEvent.setup();
    useInviteApi();
    const { dialog } = renderModal();
    const email = within(dialog).getByLabelText('Email');

    await user.click(within(dialog).getByRole('button', { name: 'Invite' }));
    expect(await within(dialog).findByText(/valid email/i)).toBeInTheDocument();

    await user.type(email, 'anna@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Invite' }));
    expect(await within(dialog).findByText('This person is already a member')).toBeInTheDocument();

    await user.clear(email);
    await user.type(email, 'boris@example.com');
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'admin');
    await user.click(within(dialog).getByRole('button', { name: 'Invite' }));
    expect(
      await screen.findByText(`Boris Petrov joined ${teamWorkspace.name}`),
    ).toBeInTheDocument();
    expect(email).toHaveValue('');
  });

  it('invites a new address by email and shows the link', async () => {
    const user = userEvent.setup();
    const state = useInviteApi();
    const { dialog } = renderModal();

    await user.type(within(dialog).getByLabelText('Email'), 'olga@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Invite' }));
    expect(await within(dialog).findByText(/We've emailed them an invitation/)).toBeInTheDocument();
    expect(
      within(dialog).getByDisplayValue(`${window.location.origin}/invite/tok-1`),
    ).toBeVisible();
    expect(state.bodies).toEqual([{ email: 'olga@example.com', role: 'member' }]);
    // The new invitation is listed as pending
    expect(
      await within(dialog).findByRole('button', { name: 'Revoke invitation for olga@example.com' }),
    ).toBeInTheDocument();
  });

  it('creates a shareable link and revokes a pending invitation', async () => {
    const user = userEvent.setup();
    const state = useInviteApi([invitation()]);
    const { dialog } = renderModal();

    await user.selectOptions(within(dialog).getByLabelText('Role for the link'), 'viewer');
    await user.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(
      await within(dialog).findByDisplayValue(`${window.location.origin}/invite/tok-link`),
    ).toBeInTheDocument();
    expect(state.bodies).toEqual([{ role: 'viewer' }]);

    await user.click(
      await within(dialog).findByRole('button', { name: 'Revoke invitation for olga@example.com' }),
    );
    expect(await screen.findByText('Invitation revoked')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).queryByRole('button', { name: /Revoke invitation for/ }),
      ).not.toBeInTheDocument(),
    );
  });
});
