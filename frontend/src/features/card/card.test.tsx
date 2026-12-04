import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { routes } from '@/app/router';
import type { BoardDetail, Card, Comment, Label, UserPublic } from '@/shared/api/types';
import {
  makeBoard,
  makeBoardDetail,
  makeList,
  signedInRefresh,
  teamWorkspace,
  testUser,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const API = '*/api/v1';
const boardId = makeBoard().id;
const cardId = 'l-todo-c1';

const mate: UserPublic = {
  id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a02',
  name: 'Boris Petrov',
  email: 'boris@example.com',
  avatar_url: null,
};
const me: UserPublic = {
  id: testUser.id,
  name: testUser.name,
  email: testUser.email,
  avatar_url: null,
};
const frontend: Label = { id: 'lb-1', board_id: boardId, name: 'Frontend', color: 'blue' };

function boardDetail(): BoardDetail {
  return makeBoardDetail(makeBoard(), {
    lists: [
      makeList({ id: 'l-todo', title: 'To do' }, [
        { title: 'Card modal', checklist_done: 1, checklist_total: 2, member_ids: [mate.id] },
      ]),
      makeList({ id: 'l-done', title: 'Done', position: 2048 }),
    ],
    members: [
      { user: me, role: 'owner' },
      { user: mate, role: 'member' },
    ],
    labels: [frontend],
  });
}

function cardDetail(overrides: Partial<Card> = {}): Card {
  return {
    id: cardId,
    board_id: boardId,
    list_id: 'l-todo',
    title: 'Card modal',
    description: '',
    position: 1024,
    due_date: null,
    priority: null,
    cover_url: null,
    cover_attachment_id: null,
    cover_color: null,
    is_archived: false,
    archived_at: null,
    created_by: testUser.id,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    labels: [],
    members: [mate],
    checklists: [
      {
        id: 'cl-1',
        card_id: cardId,
        title: 'Checklist',
        position: 1024,
        items: [
          { id: 'it-1', checklist_id: 'cl-1', text: 'Layout', is_done: true, position: 1024 },
          { id: 'it-2', checklist_id: 'cl-1', text: 'Tests', is_done: false, position: 2048 },
        ],
      },
    ],
    attachments: [],
    comments_count: 0,
    ...overrides,
  };
}

/** A signed-in owner on a board with one card; `card` is the server state of that card. */
function useCardApi(card: Card = cardDetail()) {
  const state = { card, comments: [] as Comment[] };
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([])),
    http.get(`${API}/boards/:id`, () => HttpResponse.json(boardDetail())),
    http.get(`${API}/cards/:id`, ({ params }) =>
      params.id === cardId
        ? HttpResponse.json(state.card)
        : HttpResponse.json(
            { error: { code: 'not_found', message: 'Card not found', details: null } },
            { status: 404 },
          ),
    ),
    http.get(`${API}/cards/:id/comments`, () =>
      HttpResponse.json({ items: state.comments, next_cursor: null }),
    ),
    http.get(`${API}/cards/:id/activity`, () =>
      HttpResponse.json({
        items: [
          {
            id: 'a-1',
            board_id: boardId,
            card_id: cardId,
            action: 'card.label_added',
            payload: { label: 'Backend' },
            user: me,
            created_at: '2026-12-01T10:00:00Z',
          },
        ],
        next_cursor: null,
      }),
    ),
  );
  return state;
}

async function openCardDialog() {
  return screen.findByRole('dialog', { name: 'Card modal' }, { timeout: 3000 });
}

describe('card window', () => {
  it('opens from a direct link over its board and closes back to the board', async () => {
    const user = userEvent.setup();
    useCardApi();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}?priority=high`);

    const dialog = await openCardDialog();
    // The board is rendered under the window
    expect(screen.getByRole('region', { name: 'To do' })).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Tests' })).not.toBeChecked();
    expect(within(dialog).getByRole('img', { name: 'Boris Petrov' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens a card with a click on its tile and with Enter', async () => {
    const user = userEvent.setup();
    useCardApi();
    renderRoutes(routes, `/boards/${boardId}`);

    const tile = await screen.findByRole('article', { name: 'Card modal' });
    await user.click(tile);
    const dialog = await openCardDialog();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    const button = tile.closest<HTMLElement>('[role="button"]');
    expect(button).not.toBeNull();
    button?.focus();
    await user.keyboard('{Enter}');
    expect(await openCardDialog()).toBeInTheDocument();
  });

  it('shows labels, assignees and checklist progress on the tile', async () => {
    useCardApi();
    renderRoutes(routes, `/boards/${boardId}`);

    const tile = await screen.findByRole('article', { name: 'Card modal' });
    expect(within(tile).getByText('1/2')).toBeInTheDocument();
    expect(within(tile).getByRole('img', { name: 'Assignees: Boris Petrov' })).toBeInTheDocument();
  });

  it('does not run scripts or javascript: links from the description', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    useCardApi(
      cardDetail({
        description:
          '**Bold** <script>alert(1)</script> <img src=x onerror="alert(2)"> [click](javascript:alert(3)) [docs](https://example.com)',
      }),
    );
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    const section = within(dialog).getByRole('region', { name: 'Description' });
    expect(within(section).getByText('Bold').tagName).toBe('STRONG');
    expect(section.querySelector('script')).toBeNull();
    expect(section.querySelector('img')).toBeNull();
    expect(section.querySelector('[onerror]')).toBeNull();
    const unsafe = within(section).getByText('click');
    expect(unsafe.getAttribute('href') ?? '').not.toMatch(/javascript:/i);
    const safe = within(section).getByRole('link', { name: 'docs' });
    expect(safe).toHaveAttribute('href', 'https://example.com');
    expect(safe).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('checks an item and updates the tile progress at once', async () => {
    const user = userEvent.setup();
    const state = useCardApi();
    let release: () => void = () => undefined;
    server.use(
      http.patch(`${API}/checklist-items/:id`, async ({ request }) => {
        const body = (await request.json()) as { is_done: boolean };
        // Hold the answer: the tile must change before the server replies
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        const checklist = state.card.checklists[0];
        if (!checklist) throw new Error('no checklist');
        const updated = {
          ...checklist,
          items: checklist.items.map((item) =>
            item.id === 'it-2' ? { ...item, is_done: body.is_done } : item,
          ),
        };
        state.card = { ...state.card, checklists: [updated] };
        return HttpResponse.json({ card_id: cardId, checklists: [updated] });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Tests' }));

    const tile = screen.getByRole('article', { name: 'Card modal', hidden: true });
    await waitFor(() => expect(within(tile).getByText('2/2')).toBeInTheDocument());
    expect(within(dialog).getByRole('progressbar', { name: 'Checklist progress' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    release();
    await waitFor(() =>
      expect(within(dialog).getByRole('checkbox', { name: 'Tests' })).toBeChecked(),
    );
  });

  it('adds a label from the picker', async () => {
    const user = userEvent.setup();
    const state = useCardApi();
    const calls: string[] = [];
    server.use(
      http.put(`${API}/cards/:id/labels/:labelId`, ({ params }) => {
        calls.push(String(params.labelId));
        state.card = { ...state.card, labels: [frontend] };
        return HttpResponse.json(state.card);
      }),
    );
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Change labels' }));
    await user.click(await screen.findByRole('button', { name: 'Frontend', pressed: false }));

    await waitFor(() => expect(calls).toEqual([frontend.id]));
    expect(await screen.findByRole('button', { name: 'Frontend', pressed: true })).toBeVisible();
    const tile = screen.getByRole('article', { name: 'Card modal', hidden: true });
    await waitFor(() => expect(within(tile).getByText('Frontend')).toBeInTheDocument());
  });

  it('suggests people after @ and saves the mention markup', async () => {
    const user = userEvent.setup();
    const state = useCardApi();
    const sent: string[] = [];
    server.use(
      http.post(`${API}/cards/:id/comments`, async ({ request }) => {
        const { text } = (await request.json()) as { text: string };
        sent.push(text);
        const comment: Comment = {
          id: 'cm-1',
          card_id: cardId,
          author: me,
          text,
          created_at: new Date().toISOString(),
          edited_at: null,
        };
        state.comments = [comment];
        return HttpResponse.json(comment, { status: 201 });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    const editor = within(dialog).getByRole('combobox', { name: 'Write a comment' });
    await user.type(editor, 'Please review @bor');
    const option = await within(dialog).findByRole('option', { name: /Boris Petrov/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(editor).toHaveValue('Please review @Boris Petrov ');
    await user.type(editor, 'today');
    await user.click(within(dialog).getByRole('button', { name: 'Comment' }));

    await waitFor(() =>
      expect(sent).toEqual([`Please review @[Boris Petrov](user:${mate.id}) today`]),
    );
    const comments = await within(dialog).findByRole('list', { name: 'Comments' });
    expect(within(comments).getByText('@Boris Petrov')).toBeInTheDocument();
  });

  it('refuses files over 10 MB before uploading', async () => {
    const user = userEvent.setup();
    useCardApi();
    const uploads: string[] = [];
    server.use(
      http.post(`${API}/cards/:id/attachments`, () => {
        uploads.push('called');
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    const big = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    await user.upload(within(dialog).getByLabelText('Choose files to attach'), big);

    expect(await screen.findByText('huge.pdf is larger than 10 MB.')).toBeInTheDocument();
    expect(uploads).toEqual([]);
  });

  it('shows the card history', async () => {
    const user = userEvent.setup();
    useCardApi();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    await user.click(within(dialog).getByRole('tab', { name: 'Activity' }));
    const history = await within(dialog).findByRole('list', { name: 'History' });
    expect(within(history).getByText(/added label Backend/)).toBeInTheDocument();
  });

  it('redirects a short card link to the card on its board', async () => {
    useCardApi();
    renderRoutes(routes, `/cards/${cardId}`);

    expect(await openCardDialog()).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'To do' })).toBeInTheDocument();
  });

  it('shows a missing card inside the board', async () => {
    useCardApi();
    renderRoutes(routes, `/boards/${boardId}/cards/missing`);

    expect(await screen.findByText(/Card not found|does not exist/i)).toBeInTheDocument();
  });
});
