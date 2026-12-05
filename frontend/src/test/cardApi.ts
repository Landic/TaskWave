import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import type { BoardDetail, Card, Comment, Label, UserPublic } from '@/shared/api/types';
import {
  makeBoard,
  makeBoardDetail,
  makeList,
  signedInRefresh,
  teamWorkspace,
  testUser,
} from '@/test/fixtures';
import { server } from '@/test/server';

/** A board with one card ("Card modal") and the API behind its card window. */
export const API = '*/api/v1';
export const boardId = makeBoard().id;
export const cardId = 'l-todo-c1';

export const mate: UserPublic = {
  id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a02',
  name: 'Boris Petrov',
  email: 'boris@example.com',
  avatar_url: null,
};
export const me: UserPublic = {
  id: testUser.id,
  name: testUser.name,
  email: testUser.email,
  avatar_url: null,
};
export const frontend: Label = { id: 'lb-1', board_id: boardId, name: 'Frontend', color: 'blue' };

export function boardDetail(): BoardDetail {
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

export function cardDetail(overrides: Partial<Card> = {}): Card {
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
export function mockCardApi(card: Card = cardDetail()) {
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

export async function openCardDialog() {
  return screen.findByRole('dialog', { name: 'Card modal' });
}
