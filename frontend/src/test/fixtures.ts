import { http, HttpResponse } from 'msw';

import type {
  Board,
  Role,
  TokenResponse,
  User,
  Workspace,
  WorkspaceMember,
} from '@/shared/api/types';

export const testUser: User = {
  id: '6f1c1a52-1f0e-4f8a-9d55-0d6f0b8c1a01',
  email: 'anna@example.com',
  name: 'Anna Kovaleva',
  avatar_url: null,
  created_at: '2026-12-01T10:00:00Z',
};

export function tokenResponse(accessToken = 'access-1', user: User = testUser): TokenResponse {
  return { access_token: accessToken, token_type: 'bearer', expires_in: 900, user };
}

export function apiError(status: number, code: string, message: string, details: unknown = null) {
  return HttpResponse.json({ error: { code, message, details } }, { status });
}

/** Refresh succeeds: the app starts with a restored session. */
export const signedInRefresh = http.post('*/api/v1/auth/refresh', () =>
  HttpResponse.json(tokenResponse()),
);

export const teamWorkspace: Workspace = {
  id: '0b6f3a3e-5d0a-4c55-9f0e-1a2b3c4d5e01',
  name: 'Diploma Team',
  is_personal: false,
  owner_id: testUser.id,
  created_at: '2026-12-01T10:00:00Z',
  my_role: 'owner',
  members_count: 3,
};

export const personalWorkspace: Workspace = {
  id: '0b6f3a3e-5d0a-4c55-9f0e-1a2b3c4d5e02',
  name: 'Personal',
  is_personal: true,
  owner_id: testUser.id,
  created_at: '2026-12-01T10:00:00Z',
  my_role: 'owner',
  members_count: 1,
};

export function makeBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: 'b0a1d000-0000-4000-8000-000000000001',
    workspace_id: teamWorkspace.id,
    workspace_name: teamWorkspace.name,
    title: 'TaskWave development',
    description: '',
    background: 'color:#2B4FCF',
    is_public: false,
    is_archived: false,
    archived_at: null,
    created_by: testUser.id,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    my_role: 'owner',
    is_favorite: false,
    can_manage: true,
    cards_count: 0,
    ...overrides,
  };
}

export function makeMember(user: User, role: Role): WorkspaceMember {
  return {
    user: { id: user.id, name: user.name, email: user.email, avatar_url: null },
    role,
    joined_at: '2026-12-01T10:00:00Z',
  };
}
