import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, type WebSocketHandlerConnection } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { describeNotification } from '@/features/notifications/notificationText';
import type { Notification } from '@/shared/api/types';
import { makeBoard, makeBoardDetail, nth, signedInRefresh, teamWorkspace } from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { realtime, server } from '@/test/server';

const API = '*/api/v1';
const maxim = { id: 'u-maxim', name: 'Maxim Orlov', email: 'maxim@example.com', avatar_url: null };
const board = makeBoard();

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n1',
    type: 'card.assigned',
    actor: maxim,
    payload: {
      board_id: board.id,
      board_title: 'Diploma',
      card_id: 'c1',
      card_title: 'Write the spec',
    },
    is_read: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

/** Serves the notifications and collects `/ws/me` sockets. */
function useNotificationsApi(items: Notification[]) {
  const state = { items, reads: [] as string[] };
  const sockets: WebSocketHandlerConnection['client'][] = [];
  const unread = () => state.items.filter((item) => !item.is_read).length;
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/notifications`, ({ request }) => {
      const limit = Number(new URL(request.url).searchParams.get('limit') ?? 20);
      return HttpResponse.json({
        items: state.items.slice(0, limit),
        next_cursor: null,
        unread_count: unread(),
      });
    }),
    http.post(`${API}/notifications/read-all`, () => {
      state.reads.push('all');
      state.items = state.items.map((item) => ({ ...item, is_read: true }));
      return HttpResponse.json({ unread_count: 0 });
    }),
    http.post(`${API}/notifications/:id/read`, ({ params }) => {
      state.reads.push(String(params.id));
      state.items = state.items.map((item) =>
        item.id === params.id ? { ...item, is_read: true } : item,
      );
      return HttpResponse.json(state.items.find((item) => item.id === params.id));
    }),
    http.get(`${API}/boards/:id`, () => HttpResponse.json(makeBoardDetail(board))),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([board])),
    http.get(`${API}/cards/:id`, () => new HttpResponse(null, { status: 404 })),
    realtime.addEventListener('connection', ({ client }) => {
      if (client.url.pathname === '/ws/me') sockets.push(client);
    }),
  );
  return {
    state,
    async socket() {
      await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
      return nth(sockets, -1);
    },
  };
}

const bell = (count?: number) =>
  screen.findByRole('button', {
    name: count ? `Notifications, ${count} unread` : 'Notifications',
  });

describe('notifications', () => {
  it('counts unread, shows the panel and marks everything read', async () => {
    const user = userEvent.setup();
    const api = useNotificationsApi([
      notification(),
      notification({
        id: 'n2',
        type: 'comment.mentioned',
        payload: { ...notification().payload, excerpt: 'Can you check this?' },
      }),
      notification({ id: 'n3', type: 'board.added', is_read: true }),
    ]);
    renderRoutes(routes, '/');
    const socket = await api.socket();
    socket.send(JSON.stringify({ type: 'ready', data: { unread_count: 2 } }));

    await user.click(await bell(2));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    const rows = await within(panel).findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Maxim Orlov assigned you to a card');
    expect(rows[0]).toHaveTextContent('Write the spec · Diploma');
    expect(rows[1]).toHaveTextContent('Can you check this?');
    expect(within(panel).getAllByLabelText('Unread')).toHaveLength(2);

    await user.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
    expect(within(panel).queryByLabelText('Unread')).not.toBeInTheDocument();
    expect(await bell()).toBeInTheDocument();
    await waitFor(() => expect(api.state.reads).toEqual(['all']));
  });

  it('adds live notifications and follows the link', async () => {
    const user = userEvent.setup();
    const api = useNotificationsApi([]);
    renderRoutes(routes, '/');
    const socket = await api.socket();
    await user.click(await bell());
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findByText("You're all caught up")).toBeInTheDocument();

    const item = notification({ id: 'n9' });
    api.state.items = [item];
    socket.send(JSON.stringify({ type: 'notification.created', data: { notification: item } }));
    expect(await bell(1)).toBeInTheDocument();
    const row = await within(panel).findByRole('button', { name: /assigned you to a card/ });

    await user.click(row);
    await waitFor(() => expect(api.state.reads).toEqual(['n9']));
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument();
    expect(await bell()).toBeInTheDocument();
  });

  it('follows reads made in another tab', async () => {
    const user = userEvent.setup();
    const api = useNotificationsApi([notification()]);
    renderRoutes(routes, '/');
    const socket = await api.socket();
    socket.send(JSON.stringify({ type: 'ready', data: { unread_count: 1 } }));
    await user.click(await bell(1));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    await within(panel).findByLabelText('Unread');

    socket.send(
      JSON.stringify({ type: 'notification.read', data: { ids: ['n1'], unread_count: 0 } }),
    );
    await waitFor(() => expect(within(panel).queryByLabelText('Unread')).not.toBeInTheDocument());
    expect(await bell()).toBeInTheDocument();
  });
});

describe('describeNotification', () => {
  const now = new Date('2026-12-04T10:00:00Z');

  it('links cards, boards and workspaces', () => {
    expect(describeNotification(notification()).link).toBe(`/boards/${board.id}/cards/c1`);
    const added = describeNotification(
      notification({ type: 'board.added', payload: { board_id: 'b2', board_title: 'Ops' } }),
    );
    expect(added).toMatchObject({
      text: 'added you to a board',
      context: 'Ops',
      link: '/boards/b2',
    });
    const workspace = describeNotification(
      notification({
        type: 'workspace.joined',
        payload: { workspace_id: 'w1', workspace_name: 'Team' },
      }),
    );
    expect(workspace).toMatchObject({ text: 'joined your workspace', link: '/workspaces/w1' });
  });

  it('describes due dates without an actor', () => {
    const due = (iso: string) =>
      describeNotification(
        notification({
          type: 'card.due_soon',
          actor: null,
          payload: { ...notification().payload, due_date: iso },
        }),
        now,
      );
    expect(due('2026-12-04T13:00:00Z')).toMatchObject({
      actor: null,
      text: '“Write the spec” is due in 3 hours',
    });
    expect(due('2026-12-04T11:00:00Z').text).toBe('“Write the spec” is due in 1 hour');
    expect(due('2026-12-04T09:00:00Z').text).toBe('“Write the spec” is due now');
  });

  it('falls back for unknown types', () => {
    expect(describeNotification(notification({ type: 'future.thing', payload: {} }))).toMatchObject(
      { text: 'sent you a notification', link: null },
    );
  });
});
