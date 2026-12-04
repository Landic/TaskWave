import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { isTypingTarget } from '@/shared/lib/hotkeys';
import {
  makeBoard,
  makeBoardDetail,
  makeList,
  signedInRefresh,
  teamWorkspace,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const API = '*/api/v1';
const board = makeBoard();

function useBoardApi() {
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([board])),
    http.get(`${API}/boards/:id`, () =>
      HttpResponse.json(
        makeBoardDetail(board, {
          lists: [
            makeList({ id: 'l-todo', title: 'To do' }, [
              { id: 'c1', title: 'Spec', list_id: 'l-todo' },
            ]),
            makeList({ id: 'l-done', title: 'Done', position: 2048 }, [
              { id: 'c2', title: 'Logo', list_id: 'l-done' },
            ]),
          ],
        }),
      ),
    ),
  );
}

/** jsdom has no layout: "/" may open the phone search field next to the desktop one */
const searchFocused = () =>
  document.activeElement?.getAttribute('role') === 'combobox' &&
  document.activeElement.getAttribute('aria-label') === 'Search cards';

describe('keyboard shortcuts', () => {
  it('"/" focuses the search, but not while typing elsewhere', async () => {
    const user = userEvent.setup();
    useBoardApi();
    renderRoutes(routes, `/boards/${board.id}`);
    const todo = await screen.findByRole('region', { name: 'To do' });

    await user.keyboard('/');
    expect(searchFocused()).toBe(true);
    expect(document.activeElement).toHaveValue('');

    // In a text field "/" is just a character
    await user.click(within(todo).getByRole('button', { name: 'Add card' }));
    const title = within(todo).getByRole('textbox', { name: 'New card title in To do' });
    await user.type(title, 'a/b');
    expect(title).toHaveValue('a/b');
    expect(searchFocused()).toBe(false);
  });

  it('"n" adds a card to the focused list', async () => {
    const user = userEvent.setup();
    useBoardApi();
    renderRoutes(routes, `/boards/${board.id}`);
    const done = await screen.findByRole('region', { name: 'Done' });

    within(done).getByRole('button', { name: /Logo/ }).focus();
    await user.keyboard('n');
    const field = await within(done).findByRole('textbox', { name: 'New card title in Done' });
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue('');
  });

  it('"?" lists the shortcuts and Esc closes the list; nothing fires behind a window', async () => {
    const user = userEvent.setup();
    useBoardApi();
    renderRoutes(routes, `/boards/${board.id}`);
    await screen.findByRole('region', { name: 'To do' });

    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Search cards')).toBeInTheDocument();

    await user.keyboard('n/');
    expect(screen.queryByRole('textbox', { name: /New card title/ })).not.toBeInTheDocument();
    expect(searchFocused()).toBe(false);

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument(),
    );
  });

  it('opens the shortcut list from the account menu', async () => {
    const user = userEvent.setup();
    useBoardApi();
    renderRoutes(routes, '/');
    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    await user.click(screen.getByRole('menuitem', { name: 'Keyboard shortcuts' }));
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });
});

describe('isTypingTarget', () => {
  it('knows text fields', () => {
    const input = document.createElement('input');
    const div = document.createElement('div');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(div)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
