import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeAll, describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import type { Attachment, Card, Checklist, Comment } from '@/shared/api/types';
import {
  API,
  boardId,
  cardDetail,
  cardId,
  mate,
  me,
  openCardDialog,
  mockCardApi,
} from '@/test/cardApi';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

beforeAll(async () => {
  await import('@/pages/CardModalRoute');
}, 60_000);

interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** The card API with state: every change is recorded and reflected in the card. */
function mockEditableCard(card: Card = cardDetail()) {
  const state = mockCardApi(card);
  const calls: Call[] = [];
  const record = async (request: Request) => {
    const body: unknown = request.headers.get('content-type')?.includes('json')
      ? await request.json()
      : null;
    calls.push({ method: request.method, path: new URL(request.url).pathname, body });
    return body;
  };
  const checklists = (items: Checklist[]) => {
    state.card = { ...state.card, checklists: items };
    return HttpResponse.json({ card_id: cardId, checklists: items });
  };
  server.use(
    http.patch(`${API}/cards/:id`, async ({ request }) => {
      const body = (await record(request)) as Partial<Card>;
      state.card = { ...state.card, ...body };
      return HttpResponse.json(state.card);
    }),
    http.put(`${API}/cards/:id/members/:userId`, async ({ request, params }) => {
      await record(request);
      const person = [me, mate].find((user) => user.id === params.userId);
      if (person) state.card = { ...state.card, members: [...state.card.members, person] };
      return HttpResponse.json(state.card);
    }),
    http.delete(`${API}/cards/:id/members/:userId`, async ({ request, params }) => {
      await record(request);
      state.card = {
        ...state.card,
        members: state.card.members.filter((user) => user.id !== params.userId),
      };
      return HttpResponse.json(state.card);
    }),
    http.post(`${API}/cards/:id/checklists`, async ({ request }) => {
      const { title } = (await record(request)) as { title: string };
      return checklists([
        ...state.card.checklists,
        { id: 'cl-2', card_id: cardId, title, position: 2048, items: [] },
      ]);
    }),
    http.post(`${API}/checklists/:id/items`, async ({ request, params }) => {
      const { text } = (await record(request)) as { text: string };
      return checklists(
        state.card.checklists.map((list) =>
          list.id === params.id
            ? {
                ...list,
                items: [
                  ...list.items,
                  { id: 'it-new', checklist_id: list.id, text, is_done: false, position: 9000 },
                ],
              }
            : list,
        ),
      );
    }),
    http.delete(`${API}/checklist-items/:id`, async ({ request, params }) => {
      await record(request);
      state.card = {
        ...state.card,
        checklists: state.card.checklists.map((list) => ({
          ...list,
          items: list.items.filter((item) => item.id !== params.id),
        })),
      };
      return new HttpResponse(null, { status: 204 });
    }),
    http.patch(`${API}/comments/:id`, async ({ request, params }) => {
      const { text } = (await record(request)) as { text: string };
      state.comments = state.comments.map((comment) =>
        comment.id === params.id
          ? { ...comment, text, edited_at: new Date().toISOString() }
          : comment,
      );
      return HttpResponse.json(state.comments.find((comment) => comment.id === params.id));
    }),
    http.delete(`${API}/comments/:id`, async ({ request, params }) => {
      await record(request);
      state.comments = state.comments.filter((comment) => comment.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${API}/cards/:id/attachments`, () => {
      calls.push({ method: 'POST', path: 'upload', body: null });
      const attachment: Attachment = {
        id: 'at-1',
        card_id: cardId,
        filename: 'notes.txt',
        content_type: 'text/plain',
        size: 5,
        url: '/media/notes.txt',
        thumbnail_url: null,
        is_image: false,
        uploaded_by: me,
        created_at: new Date().toISOString(),
      } as Attachment;
      state.card = { ...state.card, attachments: [attachment] };
      return HttpResponse.json(attachment, { status: 201 });
    }),
    http.delete(`${API}/attachments/:id`, async ({ request }) => {
      await record(request);
      state.card = { ...state.card, attachments: [] };
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API}/cards/:id`, async ({ request }) => {
      await record(request);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { state, calls };
}

const comment = (text: string): Comment => ({
  id: 'cm-1',
  card_id: cardId,
  author: me,
  text,
  created_at: '2026-12-01T10:00:00Z',
  edited_at: null,
});

describe('card window editing', () => {
  it('assigns and unassigns people from the picker', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Change assignees' }));
    const search = await screen.findByRole('textbox', { name: 'Search people' });
    await user.type(search, 'zzz');
    expect(screen.getByText('Nobody found')).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'anna');
    const people = screen.getByRole('list', { name: 'Board members' });
    await user.click(within(people).getByRole('button', { name: me.name, pressed: false }));
    await waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ method: 'PUT', path: expect.stringContaining(me.id) }),
      ),
    );
    expect(await within(dialog).findByRole('img', { name: me.name })).toBeInTheDocument();

    await user.clear(search);
    await user.click(within(people).getByRole('button', { name: mate.name, pressed: true }));
    await waitFor(() =>
      expect(within(dialog).queryByRole('img', { name: mate.name })).not.toBeInTheDocument(),
    );
    expect(calls.map((call) => call.method)).toEqual(['PUT', 'DELETE']);
  });

  it('sets the priority and the due date, and removes the due date', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();

    await user.selectOptions(within(dialog).getByLabelText('Priority'), 'high');
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ priority: 'high' }));
    const tile = screen.getByRole('article', { name: 'Card modal', hidden: true });
    await waitFor(() => expect(within(tile).getByText('High')).toBeInTheDocument());

    const due = within(dialog).getByLabelText('Due date');
    await user.type(due, '2026-12-24T18:30');
    await waitFor(() =>
      expect(calls.at(-1)?.body).toEqual({
        due_date: new Date('2026-12-24T18:30').toISOString(),
      }),
    );
    await user.click(await within(dialog).findByRole('button', { name: 'Remove the due date' }));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ due_date: null }));
  });

  it('writes a description with a preview, saves it and cancels with Esc', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();

    await user.click(
      within(dialog).getByRole('button', { name: /Add a more detailed description/ }),
    );
    const editor = within(dialog).getByRole('textbox', { name: 'Description (Markdown)' });
    await user.type(editor, '**Ship** it');
    await user.click(within(dialog).getByRole('tab', { name: 'Preview' }));
    expect(within(dialog).getByText('Ship').tagName).toBe('STRONG');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ description: '**Ship** it' }));

    await user.click(await within(dialog).findByRole('button', { name: 'Edit' }));
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Description (Markdown)' }),
      ' later{Escape}',
    );
    // Esc leaves the editor, not the card
    expect(screen.getByRole('dialog', { name: 'Card modal' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: /Description/ })).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('adds a checklist, adds an item and deletes one', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();
    const actions = within(dialog).getByRole('complementary', { name: 'Card actions' });

    await user.click(within(actions).getByRole('button', { name: 'Checklist' }));
    await waitFor(() => expect(within(dialog).getAllByText('Checklist').length).toBeGreaterThan(1));
    expect(calls[0]).toMatchObject({ method: 'POST', body: { title: 'Checklist' } });

    const [first] = within(dialog).getAllByRole('button', { name: /Add an item/ });
    if (!first) throw new Error('No item composer');
    await user.click(first);
    await user.type(
      within(dialog).getByRole('textbox', { name: 'New item in Checklist' }),
      'Docs{Enter}',
    );
    expect(await within(dialog).findByRole('checkbox', { name: 'Docs' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete item Layout' }));
    await waitFor(() =>
      expect(within(dialog).queryByRole('checkbox', { name: 'Layout' })).not.toBeInTheDocument(),
    );
    expect(calls.map((call) => call.method)).toEqual(['POST', 'POST', 'DELETE']);
  });

  it('edits and deletes an own comment', async () => {
    const user = userEvent.setup();
    const { state, calls } = mockEditableCard();
    state.comments = [comment('First draft')];
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();
    const list = await within(dialog).findByRole('list', { name: 'Comments' });
    expect(within(list).getByText('First draft')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: 'Edit' }));
    const editor = within(list).getByRole('combobox', { name: 'Edit comment' });
    await user.clear(editor);
    await user.type(editor, 'Final text');
    await user.click(within(list).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ text: 'Final text' }));
    expect(await within(list).findByText('Final text')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the comment?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(dialog).getByText('No comments yet')).toBeInTheDocument());
  });

  it('uploads a file and deletes it after confirming', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    const dialog = await openCardDialog();

    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await user.upload(within(dialog).getByLabelText('Choose files to attach'), file);
    const remove = await within(dialog).findByRole('button', { name: 'Delete notes.txt' });
    expect(within(dialog).getByRole('link', { name: 'Download notes.txt' })).toBeInTheDocument();

    await user.click(remove);
    const confirm = await screen.findByRole('dialog', { name: 'Delete the attachment?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(
        within(dialog).queryByRole('link', { name: 'Download notes.txt' }),
      ).not.toBeInTheDocument(),
    );
    expect(calls.map((call) => call.method)).toEqual(['POST', 'DELETE']);
  });

  it('archives the card and closes the window; deletes after confirming', async () => {
    const user = userEvent.setup();
    const { calls } = mockEditableCard();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    let dialog = await openCardDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Card modal' })).not.toBeInTheDocument(),
    );
    expect(calls[0]?.body).toEqual({ is_archived: true });
    expect(screen.queryByRole('article', { name: 'Card modal' })).not.toBeInTheDocument();

    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);
    dialog = await openCardDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the card?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete card' }));
    await waitFor(() => expect(calls.at(-1)?.method).toBe('DELETE'));
  });
});
