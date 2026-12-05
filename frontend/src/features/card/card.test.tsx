import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { routes } from '@/app/router';
import type { Comment } from '@/shared/api/types';
import {
  API,
  boardId,
  cardDetail,
  cardId,
  frontend,
  mate,
  me,
  openCardDialog,
  mockCardApi,
} from '@/test/cardApi';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

// The card window is a lazy chunk: load it before the timed tests (slow under coverage)
beforeAll(async () => {
  await import('@/pages/CardModalRoute');
}, 60_000);

describe('card window', () => {
  it('opens from a direct link over its board and closes back to the board', async () => {
    const user = userEvent.setup();
    mockCardApi();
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
    mockCardApi();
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
    mockCardApi();
    renderRoutes(routes, `/boards/${boardId}`);

    const tile = await screen.findByRole('article', { name: 'Card modal' });
    expect(within(tile).getByText('1/2')).toBeInTheDocument();
    expect(within(tile).getByRole('img', { name: 'Assignees: Boris Petrov' })).toBeInTheDocument();
  });

  it('does not run scripts or javascript: links from the description', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    mockCardApi(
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
    const state = mockCardApi();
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
    const state = mockCardApi();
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
    const state = mockCardApi();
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
    mockCardApi();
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
    mockCardApi();
    renderRoutes(routes, `/boards/${boardId}/cards/${cardId}`);

    const dialog = await openCardDialog();
    await user.click(within(dialog).getByRole('tab', { name: 'Activity' }));
    const history = await within(dialog).findByRole('list', { name: 'History' });
    expect(within(history).getByText(/added label Backend/)).toBeInTheDocument();
  });

  it('redirects a short card link to the card on its board', async () => {
    mockCardApi();
    renderRoutes(routes, `/cards/${cardId}`);

    expect(await openCardDialog()).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'To do' })).toBeInTheDocument();
  });

  it('shows a missing card inside the board', async () => {
    mockCardApi();
    renderRoutes(routes, `/boards/${boardId}/cards/missing`);

    expect(await screen.findByText(/Card not found|does not exist/i)).toBeInTheDocument();
  });
});
