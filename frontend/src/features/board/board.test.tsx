import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, delay } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import type { BoardDetail, BoardListWithCards, Card } from '@/shared/api/types';
import {
  apiError,
  makeBoard,
  makeBoardDetail,
  makeCard,
  makeList,
  signedInRefresh,
  teamWorkspace,
  testUser,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const API = '*/api/v1';
const boardId = makeBoard().id;

function sampleLists(): BoardListWithCards[] {
  return [
    makeList({ id: 'l-todo', title: 'To do' }, [
      { title: 'Write the spec', priority: 'high', due_date: '2020-01-01T10:00:00Z' },
      { title: 'Pick a font', has_description: true, cover_color: '#7C3AED' },
    ]),
    makeList({ id: 'l-doing', title: 'In progress', position: 2048, wip_limit: 1 }, [
      { title: 'API', priority: 'critical' },
      { title: 'Design', priority: 'low' },
    ]),
  ];
}

/** Serves a board whose state changes with the mocked requests. */
function useBoardApi(detail: BoardDetail) {
  const state = { board: detail };
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([detail])),
    http.get(`${API}/boards/:id`, () => HttpResponse.json(state.board)),
  );
  return state;
}

function list(name: string) {
  return screen.getByRole('region', { name });
}

describe('board view', () => {
  it('shows lists, cards, counts and an exceeded WIP limit', async () => {
    useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    renderRoutes(routes, `/boards/${boardId}`);

    const todo = await screen.findByRole('region', { name: 'To do' });
    expect(within(todo).getByLabelText('2 cards')).toBeInTheDocument();
    const spec = within(todo).getByRole('article', { name: 'Write the spec' });
    expect(within(spec).getByText('High')).toBeInTheDocument();
    expect(within(spec).getByText('Overdue')).toBeInTheDocument();
    expect(within(todo).getByRole('img', { name: 'Has a description' })).toBeInTheDocument();

    const doing = list('In progress');
    expect(within(doing).getByText(/WIP limit exceeded/)).toBeInTheDocument();
    expect(within(doing).getByText(/WIP 2 \/ 1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another list' })).toBeInTheDocument();
  });

  it('adds a list and a card right away', async () => {
    const user = userEvent.setup();
    const state = useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    const created: string[] = [];
    server.use(
      http.post(`${API}/boards/:id/lists`, async ({ request }) => {
        const { title } = (await request.json()) as { title: string };
        await delay(50);
        const newList = makeList({ id: 'l-new', title, position: 3072 });
        state.board = { ...state.board, lists: [...state.board.lists, newList] };
        created.push(`list:${title}`);
        return HttpResponse.json({ ...newList, cards: undefined }, { status: 201 });
      }),
      http.post(`${API}/lists/:id/cards`, async ({ request, params }) => {
        const { title } = (await request.json()) as { title: string };
        created.push(`card:${String(params.id)}:${title}`);
        const card = makeCard({ id: 'c-new', list_id: String(params.id), title, position: 3072 });
        state.board = {
          ...state.board,
          lists: state.board.lists.map((item) =>
            item.id === params.id ? { ...item, cards: [...item.cards, card] } : item,
          ),
        };
        return HttpResponse.json({ ...card, description: '' } as unknown as Card, {
          status: 201,
        });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);

    await user.click(await screen.findByRole('button', { name: 'Add another list' }));
    await user.type(screen.getByRole('textbox', { name: 'New list title' }), 'Review{Enter}');
    // Shown before the server answers
    expect(screen.getByRole('region', { name: 'Review' })).toBeInTheDocument();
    await waitFor(() => expect(created).toEqual(['list:Review']));

    const todo = list('To do');
    await user.click(within(todo).getByRole('button', { name: 'Add card' }));
    await user.type(
      within(todo).getByRole('textbox', { name: 'New card title in To do' }),
      'Ship it{Enter}',
    );
    expect(within(todo).getByRole('article', { name: 'Ship it' })).toBeInTheDocument();
    await waitFor(() => expect(created).toContain('card:l-todo:Ship it'));
    expect(within(todo).getByLabelText('3 cards')).toBeInTheDocument();
  });

  it('removes a card that failed to save and says so', async () => {
    const user = userEvent.setup();
    useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    server.use(
      http.post(`${API}/lists/:id/cards`, async () => {
        await delay(30);
        return apiError(409, 'board_archived', 'The board is archived');
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);

    const todo = await screen.findByRole('region', { name: 'To do' });
    await user.click(within(todo).getByRole('button', { name: 'Add card' }));
    await user.type(within(todo).getByRole('textbox'), 'Doomed{Enter}');
    expect(within(todo).getByRole('article', { name: 'Doomed' })).toBeInTheDocument();

    expect(await screen.findByText('The board is archived')).toBeInTheDocument();
    expect(within(todo).queryByRole('article', { name: 'Doomed' })).not.toBeInTheDocument();
  });

  it('renames a list, sets a WIP limit and deletes a list', async () => {
    const user = userEvent.setup();
    const state = useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    const patches: unknown[] = [];
    server.use(
      http.patch(`${API}/lists/:id`, async ({ request, params }) => {
        const changes = (await request.json()) as Partial<BoardListWithCards>;
        patches.push(changes);
        state.board = {
          ...state.board,
          lists: state.board.lists.map((item) =>
            item.id === params.id ? { ...item, ...changes } : item,
          ),
        };
        const updated = state.board.lists.find((item) => item.id === params.id);
        return HttpResponse.json({ ...updated, cards: undefined });
      }),
      http.delete(`${API}/lists/:id`, ({ params }) => {
        state.board = {
          ...state.board,
          lists: state.board.lists.filter((item) => item.id !== params.id),
        };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);

    const todo = await screen.findByRole('region', { name: 'To do' });
    await user.click(within(todo).getByRole('button', { name: 'To do' }));
    const title = within(todo).getByRole('textbox', { name: 'List title' });
    await user.clear(title);
    await user.type(title, 'Backlog{Enter}');
    expect(await screen.findByRole('region', { name: 'Backlog' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'List actions: Backlog' }));
    await user.click(screen.getByRole('menuitem', { name: 'Set WIP limit' }));
    await user.type(screen.getByLabelText('Maximum cards'), '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await within(list('Backlog')).findByText(/WIP 2 \/ 5/)).toBeInTheDocument();
    expect(patches).toEqual([{ title: 'Backlog' }, { wip_limit: 5 }]);

    await user.click(screen.getByRole('button', { name: 'List actions: In progress' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete list' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete list?' });
    expect(dialog).toHaveTextContent('"In progress" and its 2 cards will be deleted');
    await user.click(within(dialog).getByRole('button', { name: 'Delete list' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'In progress' })).not.toBeInTheDocument(),
    );
  });

  it('is read-only for viewers', async () => {
    useBoardApi(
      makeBoardDetail(makeBoard({ my_role: 'viewer', can_manage: false }), {
        lists: sampleLists(),
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);

    const todo = await screen.findByRole('region', { name: 'To do' });
    expect(screen.getByText('View only')).toBeInTheDocument();
    expect(within(todo).queryByRole('button', { name: 'Add card' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /List actions/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add another list/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Board menu' })).not.toBeInTheDocument();
  });

  it('applies filters from the URL and clears them', async () => {
    const user = userEvent.setup();
    useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    renderRoutes(routes, `/boards/${boardId}?priority=high,critical`);

    const todo = await screen.findByRole('region', { name: 'To do' });
    expect(screen.getByText('2 of 4 cards')).toBeInTheDocument();
    expect(within(todo).getByRole('article', { name: 'Write the spec' })).toBeInTheDocument();
    expect(within(todo).queryByRole('article', { name: 'Pick a font' })).not.toBeInTheDocument();
    expect(within(todo).getByLabelText('1 of 2 cards shown')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove filter: Critical priority' }));
    expect(screen.getByText('1 of 4 cards')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Due/ }));
    await user.click(screen.getByRole('checkbox', { name: 'No due date' }));
    // Due AND priority: no card is high priority without a due date
    expect(screen.getByText('0 of 4 cards')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(within(todo).getByRole('article', { name: 'Pick a font' })).toBeInTheDocument();
    expect(screen.queryByText(/of 4 cards/)).not.toBeInTheDocument();
  });

  it('shows list tabs and a "+ Card" button for small screens', async () => {
    const user = userEvent.setup();
    useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    renderRoutes(routes, `/boards/${boardId}`);

    const tabs = await screen.findByRole('navigation', { name: 'Lists' });
    expect(within(tabs).getByRole('button', { name: 'To do · 2' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Add card to To do' }));
    expect(screen.getByRole('textbox', { name: 'New card title in To do' })).toHaveFocus();

    await user.click(within(tabs).getByRole('button', { name: 'In progress · 2' }));
    expect(within(tabs).getByRole('button', { name: 'In progress · 2' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Add card to In progress' }));
    expect(
      screen.getByRole('textbox', { name: 'New card title in In progress' }),
    ).toBeInTheDocument();
  });

  it('lets members drag cards and lists but not viewers', async () => {
    useBoardApi(makeBoardDetail(makeBoard(), { lists: sampleLists() }));
    const { unmount } = renderRoutes(routes, `/boards/${boardId}`);
    const todo = await screen.findByRole('region', { name: 'To do' });
    const spec = within(todo).getByRole('article', { name: 'Write the spec' });
    expect(spec.parentElement).toHaveAttribute('aria-roledescription', 'sortable');
    expect(within(todo).getByRole('button', { name: 'Move list: To do' })).toBeInTheDocument();
    unmount();

    useBoardApi(
      makeBoardDetail(makeBoard({ my_role: 'viewer', can_manage: false }), {
        lists: sampleLists(),
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);
    const readOnly = await screen.findByRole('region', { name: 'To do' });
    const card = within(readOnly).getByRole('article', { name: 'Write the spec' });
    expect(card.parentElement).not.toHaveAttribute('aria-roledescription');
    expect(screen.queryByRole('button', { name: /Move list/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add card to/ })).not.toBeInTheDocument();
  });
});

describe('board filters', () => {
  it('filters by label and by "Assigned to me"', async () => {
    const user = userEvent.setup();
    const bug = { id: 'lb-bug', board_id: boardId, name: 'Bug', color: 'red' as const };
    useBoardApi(
      makeBoardDetail(makeBoard(), {
        labels: [bug],
        lists: [
          makeList({ id: 'l-todo', title: 'To do' }, [
            { title: 'Crash on save', label_ids: [bug.id] },
            { title: 'Mine', member_ids: [testUser.id] },
            { title: 'Other' },
          ]),
        ],
      }),
    );
    renderRoutes(routes, `/boards/${boardId}`);
    const todo = await screen.findByRole('region', { name: 'To do' });

    await user.click(screen.getByRole('button', { name: 'Assigned to me' }));
    expect(screen.getByRole('button', { name: 'Assigned to me' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(todo)
        .getAllByRole('article')
        .map((card) => card.getAttribute('aria-label')),
    ).toEqual(['Mine']);
    expect(screen.getByText('1 of 3 cards')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Assigned to me' }));
    await user.click(screen.getByRole('button', { name: /^Labels/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Bug' }));
    await user.keyboard('{Escape}');
    expect(
      within(todo)
        .getAllByRole('article')
        .map((card) => card.getAttribute('aria-label')),
    ).toEqual(['Crash on save']);

    await user.click(screen.getByRole('button', { name: /^Remove filter: .*Bug/ }));
    expect(within(todo).getAllByRole('article')).toHaveLength(3);
  });
});
