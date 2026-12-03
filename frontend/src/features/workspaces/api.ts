import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiRequest } from '@/shared/api/client';
import type {
  Invitation,
  InvitationPreview,
  MemberAddResult,
  Role,
  Workspace,
  WorkspaceMember,
} from '@/shared/api/types';

export const workspaceKeys = {
  all: ['workspaces'] as const,
  detail: (id: string) => ['workspaces', id] as const,
  members: (id: string) => ['workspaces', id, 'members'] as const,
  invitations: (id: string) => ['workspaces', id, 'invitations'] as const,
  invitationPreview: (token: string) => ['invitation', token] as const,
};

export function useWorkspaces() {
  return useQuery({
    queryKey: workspaceKeys.all,
    queryFn: ({ signal }) => apiRequest<Workspace[]>('/workspaces', { signal }),
  });
}

export function useWorkspace(id: string | undefined) {
  return useQuery({
    queryKey: workspaceKeys.detail(id ?? ''),
    queryFn: ({ signal }) => apiRequest<Workspace>(`/workspaces/${id}`, { signal }),
    enabled: Boolean(id),
  });
}

export function useCreateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      apiRequest<Workspace>('/workspaces', { method: 'POST', body: { name } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
  });
}

export function useRenameWorkspace(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      apiRequest<Workspace>(`/workspaces/${id}`, { method: 'PATCH', body: { name } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      // Board payloads carry the workspace name
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
    },
  });
}

export function useDeleteWorkspace(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest<undefined>(`/workspaces/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: workspaceKeys.detail(id) });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
    },
  });
}

export function useMembers(workspaceId: string) {
  return useQuery({
    queryKey: workspaceKeys.members(workspaceId),
    queryFn: ({ signal }) =>
      apiRequest<WorkspaceMember[]>(`/workspaces/${workspaceId}/members`, { signal }),
  });
}

/** Invalidates everything that shows member counts or lists. */
function useInvalidateMembership(workspaceId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) });
    await queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspaceId) });
    await queryClient.invalidateQueries({ queryKey: workspaceKeys.all, exact: true });
    await queryClient.invalidateQueries({
      queryKey: workspaceKeys.detail(workspaceId),
      exact: true,
    });
  };
}

export function useAddMember(workspaceId: string) {
  const invalidate = useInvalidateMembership(workspaceId);
  return useMutation({
    mutationFn: (body: { email: string; role: Role }) =>
      apiRequest<MemberAddResult>(`/workspaces/${workspaceId}/members`, {
        method: 'POST',
        body,
      }),
    onSuccess: invalidate,
  });
}

export function useChangeMemberRole(workspaceId: string) {
  const invalidate = useInvalidateMembership(workspaceId);
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      apiRequest<WorkspaceMember>(`/workspaces/${workspaceId}/members/${userId}`, {
        method: 'PATCH',
        body: { role },
      }),
    onSuccess: invalidate,
  });
}

export function useRemoveMember(workspaceId: string) {
  const invalidate = useInvalidateMembership(workspaceId);
  return useMutation({
    mutationFn: (userId: string) =>
      apiRequest<undefined>(`/workspaces/${workspaceId}/members/${userId}`, {
        method: 'DELETE',
      }),
    onSuccess: invalidate,
  });
}

export function useInvitations(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: workspaceKeys.invitations(workspaceId),
    queryFn: ({ signal }) =>
      apiRequest<Invitation[]>(`/workspaces/${workspaceId}/invitations`, { signal }),
    enabled,
  });
}

export function useCreateInviteLink(workspaceId: string) {
  const invalidate = useInvalidateMembership(workspaceId);
  return useMutation({
    mutationFn: (role: Role) =>
      apiRequest<Invitation>(`/workspaces/${workspaceId}/invitations`, {
        method: 'POST',
        body: { role },
      }),
    onSuccess: invalidate,
  });
}

export function useRevokeInvitation(workspaceId: string) {
  const invalidate = useInvalidateMembership(workspaceId);
  return useMutation({
    mutationFn: (invitationId: string) =>
      apiRequest<undefined>(`/workspaces/${workspaceId}/invitations/${invitationId}`, {
        method: 'DELETE',
      }),
    onSuccess: invalidate,
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: workspaceKeys.invitationPreview(token),
    queryFn: ({ signal }) =>
      apiRequest<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`, {
        signal,
        auth: false,
      }),
    retry: false,
  });
}

export function useAcceptInvitation(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest<Workspace>(`/invitations/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
    },
  });
}

/** Full URL of an invitation page for copying. */
export function invitationLink(path: string): string {
  return `${window.location.origin}${path}`;
}
