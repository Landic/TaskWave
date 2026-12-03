import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { useMoveCard, useMoveList } from '@/features/board/api';
import { boardKeys } from '@/features/boards/api';
import type { BoardDetail } from '@/shared/api/types';
import { Toaster } from '@/shared/ui/Toaster';
import { apiError, makeBoard, makeBoardDetail, makeCard, makeList } from '@/test/fixtures';
import { server } from '@/test/server';

const API = '*/api/v1';
const board = makeBoardDetail(makeBoard(), {
  lists: [
    makeList({ id: 'l1', title: 'To do' }, [{ title: 'A' }, { title: 'B' }]),
    makeList({ id: 'l2', title: 'Done', position: 2048 }, []),
  ],
});

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  queryClient.setQueryData(boardKeys.detail(board.id), board);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
  const cached = () => queryClient.getQueryData<BoardDetail>(boardKeys.detail(board.id));
  return { wrapper, cached };
}

describe('move mutations', () => {
  it('moves a card at once and sends its neighbors', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/cards/:id/move`, async ({ request, params }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          card: { ...makeCard({ id: String(params.id), list_id: 'l2', position: 1024 }) },
          renumbered: [],
        });
      }),
      http.get(`${API}/boards/:id`, () => HttpResponse.json(board)),
    );
    const { wrapper, cached } = setup();
    const { result } = renderHook(() => useMoveCard(board.id), { wrapper });

    act(() =>
      result.current.mutate({
        cardId: 'l1-c1',
        listId: 'l2',
        anchor: { after_id: null, before_id: null },
      }),
    );
    await waitFor(() =>
      expect(cached()?.lists[1]?.cards.map((card) => card.id)).toEqual(['l1-c1']),
    );
    expect(cached()?.lists[0]?.cards.map((card) => card.id)).toEqual(['l1-c2']);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(bodies).toEqual([{ list_id: 'l2', after_id: null, before_id: null }]);
  });

  it('puts the card back and says so when the move fails', async () => {
    server.use(
      http.post(`${API}/cards/:id/move`, () =>
        apiError(409, 'board_archived', 'The board is archived'),
      ),
    );
    const { wrapper, cached } = setup();
    const { result } = renderHook(() => useMoveCard(board.id), { wrapper });

    act(() =>
      result.current.mutate({
        cardId: 'l1-c2',
        listId: 'l1',
        anchor: { after_id: null, before_id: 'l1-c1' },
      }),
    );
    expect(await screen.findByText('The board is archived')).toBeInTheDocument();
    expect(cached()?.lists[0]?.cards.map((card) => card.id)).toEqual(['l1-c1', 'l1-c2']);
  });

  it('moves a list, sending both neighbor fields', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${API}/lists/:id`, async ({ request }) => {
        bodies.push(await request.json());
        const list = makeList({ id: 'l2', title: 'Done', position: 512 });
        return HttpResponse.json({ ...list, cards: undefined });
      }),
      http.get(`${API}/boards/:id`, () => HttpResponse.json(board)),
    );
    const { wrapper, cached } = setup();
    const { result } = renderHook(() => useMoveList(board.id), { wrapper });

    act(() => result.current.mutate({ listId: 'l2', anchor: { after_id: null, before_id: 'l1' } }));
    await waitFor(() => expect(cached()?.lists.map((list) => list.id)).toEqual(['l2', 'l1']));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(bodies).toEqual([{ after_id: null, before_id: 'l1' }]);
  });
});
