import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, type WebSocketHandlerConnection } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import type { BoardDetail, Card } from '@/shared/api/types';
import {
  makeBoard,
  makeBoardDetail,
  makeCard,
  makeList,
  nth,
  signedInRefresh,
  teamWorkspace,
  testUser,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { realtime, server } from '@/test/server';

const API = '*/api/v1';
const boardId = makeBoard().id;
const maxim = { id: 'u-maxim', name: 'Maxim Orlov' };

type Client = WebSocketHandlerConnection['client'];

function sampleBoard(): BoardDetail {
  return makeBoardDetail(makeBoard(), {
    lists: [
      makeList({ id: 'l-todo', title: 'To do' }, [
        { id: 'c-spec', title: 'Write the spec', list_id: 'l-todo', position: 1024 },
      ]),
      makeList({ id: 'l-done', title: 'Done', position: 2048 }, []),
    ],
  });
}

/** Serves the board and collects the board sockets the page opens. */
function useLiveBoard() {
  const sockets: Client[] = [];
  const state = { board: sampleBoard() };
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([state.board])),
    http.get(`${API}/boards/:id`, () => HttpResponse.json(state.board)),
    realtime.addEventListener('connection', ({ client }) => {
      if (client.url.pathname.startsWith('/ws/boards/')) sockets.push(client);
    }),
  );
  return {
    state,
    sockets,
    /** The page's socket once it has authenticated */
    async socket(): Promise<Client> {
      await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
      return nth(sockets, -1);
    },
  };
}

function event(type: string, data: unknown, extra: object = {}) {
  return JSON.stringify({
    type,
    board_id: boardId,
    actor: maxim,
    data,
    ts: new Date().toISOString(),
    client_mutation_id: null,
    ...extra,
  });
}

describe('live board', () => {
  it('shows who is online', async () => {
    const live = useLiveBoard();
    renderRoutes(routes, `/boards/${boardId}`);
    const socket = await live.socket();
    await screen.findByRole('region', { name: 'To do' });

    socket.send(
      JSON.stringify({
        type: 'presence.update',
        board_id: boardId,
        data: {
          users: [
            { id: testUser.id, name: testUser.name, avatar_url: null },
            { ...maxim, avatar_url: null },
          ],
        },
      }),
    );
    const group = await screen.findByRole('group', { name: /Online now/ });
    expect(group).toHaveAccessibleName(`Online now: ${testUser.name}, Maxim Orlov`);
    expect(within(group).getByText('2 online')).toBeInTheDocument();
  });

  it("applies other people's changes and tells about moves", async () => {
    const live = useLiveBoard();
    renderRoutes(routes, `/boards/${boardId}`);
    const socket = await live.socket();
    const todo = await screen.findByRole('region', { name: 'To do' });

    socket.send(
      event('card.created', {
        card: makeCard({ id: 'c-new', title: 'From Maxim', list_id: 'l-todo', position: 2048 }),
        renumbered: [],
      }),
    );
    expect(await within(todo).findByRole('article', { name: 'From Maxim' })).toBeInTheDocument();

    socket.send(
      event('card.moved', {
        card_id: 'c-spec',
        from_list_id: 'l-todo',
        to_list_id: 'l-done',
        position: 1024,
        renumbered: [],
      }),
    );
    const done = screen.getByRole('region', { name: 'Done' });
    expect(
      await within(done).findByRole('article', { name: 'Write the spec' }),
    ).toBeInTheDocument();
    expect(within(todo).queryByRole('article', { name: 'Write the spec' })).not.toBeInTheDocument();
    expect(await screen.findByText('Maxim Orlov moved “Write the spec” to “Done”')).toBeVisible();

    socket.send(
      event('list.updated', {
        list: { ...makeList({ id: 'l-done', title: 'Shipped', position: 2048 }), cards: undefined },
      }),
    );
    expect(await screen.findByRole('region', { name: 'Shipped' })).toBeInTheDocument();
  });

  it('ignores echoes of its own changes', async () => {
    const user = userEvent.setup();
    const live = useLiveBoard();
    const mutationIds: string[] = [];
    server.use(
      http.post(`${API}/lists/:id/cards`, async ({ request }) => {
        mutationIds.push(request.headers.get('X-Client-Mutation-Id') ?? '');
        const { title } = (await request.json()) as { title: string };
        const card = makeCard({ id: 'c-mine', list_id: 'l-todo', title, position: 2048 });
        const [todo, ...rest] = live.state.board.lists;
        if (!todo) throw new Error('No list');
        live.state.board = {
          ...live.state.board,
          lists: [{ ...todo, cards: [...todo.cards, card] }, ...rest],
        };
        return HttpResponse.json({ ...card, description: '' } as unknown as Card, {
          status: 201,
        });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);
    const socket = await live.socket();
    const todo = await screen.findByRole('region', { name: 'To do' });

    await user.click(within(todo).getByRole('button', { name: 'Add card' }));
    await user.type(within(todo).getByRole('textbox'), 'Mine{Enter}');
    await waitFor(() => expect(mutationIds).toHaveLength(1));

    // The echo carries this tab's mutation id: the cache already has the card
    socket.send(
      event(
        'card.created',
        { card: makeCard({ id: 'c-echo', title: 'Echo', list_id: 'l-todo', position: 4096 }) },
        { client_mutation_id: mutationIds[0], actor: { id: testUser.id, name: testUser.name } },
      ),
    );
    // A later event from someone else shows the socket is still applying events
    socket.send(
      event('card.created', {
        card: makeCard({ id: 'c-other', title: 'Other', list_id: 'l-todo', position: 5000 }),
      }),
    );
    expect(await within(todo).findByRole('article', { name: 'Other' })).toBeInTheDocument();
    expect(within(todo).getByRole('article', { name: 'Mine' })).toBeInTheDocument();
    expect(within(todo).queryByRole('article', { name: 'Echo' })).not.toBeInTheDocument();
  });

  it('reloads the board when access is lost', async () => {
    const live = useLiveBoard();
    renderRoutes(routes, `/boards/${boardId}`);
    const socket = await live.socket();
    await screen.findByRole('region', { name: 'To do' });

    server.use(
      http.get(`${API}/boards/:id`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Board not found', details: null } },
          { status: 404 },
        ),
      ),
    );
    socket.close(4403, 'Access to the board was lost');
    expect(await screen.findByText('You no longer have access to this board.')).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'To do' })).not.toBeInTheDocument(),
    );
  });
});
