import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeAll, describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { plainSnippet } from '@/features/search/snippet';
import type { SearchHit } from '@/shared/api/types';
import {
  makeBoard,
  makeBoardDetail,
  makeCard,
  makeList,
  nth,
  signedInRefresh,
  teamWorkspace,
} from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const API = '*/api/v1';
const diploma = makeBoard({ id: 'b-diploma', title: 'Diploma' });
const ops = makeBoard({ id: 'b-ops', title: 'Ops' });

function hit(
  board: { id: string; title: string },
  card: { id: string; title: string },
  extra: Partial<SearchHit> = {},
): SearchHit {
  return {
    card: makeCard({ id: card.id, title: card.title, list_id: 'l1' }),
    board: { id: board.id, title: board.title, background: 'gradient:ocean' },
    list: { id: 'l1', title: 'To do' },
    matched_in: 'title',
    snippet: '',
    ...extra,
  };
}

const HITS = [
  hit(diploma, { id: 'c1', title: 'Card modal layout' }),
  hit(
    ops,
    { id: 'c2', title: 'Deploy script' },
    {
      matched_in: 'description',
      snippet: '…keep the modal open while uploading…',
    },
  ),
  hit(diploma, { id: 'c3', title: 'Modal focus trap' }),
];

/** Serves search results and records the queries. */
function useSearchApi(hits = HITS, nextCursor: string | null = null) {
  const requests: URLSearchParams[] = [];
  server.use(
    signedInRefresh,
    http.get(`${API}/workspaces`, () => HttpResponse.json([teamWorkspace])),
    http.get(`${API}/workspaces/:id`, () => HttpResponse.json(teamWorkspace)),
    http.get(`${API}/workspaces/:id/boards`, () => HttpResponse.json([diploma, ops])),
    http.get(`${API}/boards/:id`, ({ params }) =>
      HttpResponse.json(
        makeBoardDetail(params.id === ops.id ? ops : diploma, {
          lists: [makeList({ id: 'l1', title: 'To do' }, [])],
        }),
      ),
    ),
    http.get(`${API}/cards/:id`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${API}/search`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      const q = params.get('q') ?? '';
      const items = q === 'zzz' ? [] : hits;
      return HttpResponse.json({ items, next_cursor: q === 'zzz' ? null : nextCursor });
    }),
  );
  return requests;
}

const field = () => screen.getByRole('combobox', { name: 'Search cards' });

// The card window is a lazy chunk: load it before the timed tests (slow under coverage)
beforeAll(async () => {
  await import('@/pages/CardModalRoute');
}, 60_000);

describe('header search', () => {
  it('groups results by board and marks the words', async () => {
    const user = userEvent.setup();
    const requests = useSearchApi();
    renderRoutes(routes, '/');
    await screen.findByRole('heading', { name: /Hi,/ });

    await user.type(field(), 'modal');
    const listbox = await screen.findByRole('listbox', { name: 'Search results' });
    const groups = within(listbox).getAllByRole('group');
    expect(groups.map((group) => group.textContent)).toEqual([
      expect.stringContaining('Diploma'),
      expect.stringContaining('Ops'),
    ]);
    // Results of one board stay together, in rank order
    expect(
      within(nth(groups, 0))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([
      expect.stringContaining('Card modal layout'),
      expect.stringContaining('Modal focus trap'),
    ]);
    // Found in the description: the snippet shows where
    const deploy = within(listbox).getByRole('option', { name: /Deploy script/ });
    expect(within(deploy).getByText('modal', { selector: 'mark' })).toBeInTheDocument();
    expect(screen.getByText('3 cards found')).toBeInTheDocument();
    // Typing is debounced: one request for the whole word
    expect(requests.map((params) => params.get('q'))).toEqual(['modal']);
  });

  it('moves with arrows and opens the card with Enter', async () => {
    const user = userEvent.setup();
    useSearchApi();
    renderRoutes(routes, '/');
    await screen.findByRole('heading', { name: /Hi,/ });

    await user.type(field(), 'modal');
    await screen.findByRole('listbox');
    expect(field()).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: /Card modal layout/ }).id,
    );
    await user.keyboard('{ArrowDown}{ArrowDown}');
    // Diploma's two cards, then Ops
    expect(screen.getByRole('option', { name: /Deploy script/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: /Card modal layout/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{ArrowUp}{Enter}');
    expect(await screen.findByRole('heading', { name: 'Ops' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes with Esc, then clears, and says when nothing matches', async () => {
    const user = userEvent.setup();
    useSearchApi();
    renderRoutes(routes, '/');
    await screen.findByRole('heading', { name: /Hi,/ });

    await user.type(field(), 'zzz');
    expect(await screen.findByText('No cards match “zzz”')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('No cards match “zzz”')).not.toBeInTheDocument();
    expect(field()).toHaveValue('zzz');
    await user.keyboard('{Escape}');
    expect(field()).toHaveValue('');
  });

  it('searches one board on a board page and loads more', async () => {
    const user = userEvent.setup();
    const requests = useSearchApi(HITS.slice(0, 1), '20');
    renderRoutes(routes, `/boards/${diploma.id}`);
    await screen.findByRole('region', { name: 'To do' });

    await user.type(field(), 'layout');
    await screen.findByRole('option', { name: /Card modal layout/ });
    await user.click(screen.getByRole('button', { name: 'Only this board' }));
    await waitFor(() => expect(requests.at(-1)?.get('board_id')).toBe(diploma.id));
    expect(screen.getByRole('button', { name: 'Only this board' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Show more results' }));
    await waitFor(() => expect(requests.at(-1)?.get('cursor')).toBe('20'));
  });
});

describe('plainSnippet', () => {
  it('drops Markdown symbols and keeps link text', () => {
    expect(plainSnippet('## Plan **Bold** and `code` - [x] done item - [ ] open item')).toBe(
      'Plan Bold and code done item open item',
    );
    expect(plainSnippet('see [the doc](https://example.com) > quote')).toBe('see the doc quote');
  });
});
