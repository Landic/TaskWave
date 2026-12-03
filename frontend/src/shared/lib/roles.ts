import type { Role } from '@/shared/api/types';

/** Mirrors backend/app/services/authz.py so the UI only offers allowed actions. */
export const ROLE_RANK: Record<Role, number> = { viewer: 1, member: 2, admin: 3, owner: 4 };

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: 'Full control, including deleting the workspace',
  admin: 'Manages members, boards and settings',
  member: 'Creates boards and works on cards',
  viewer: 'Can only view boards and cards',
};

export const ALL_ROLES: Role[] = ['owner', 'admin', 'member', 'viewer'];

export function atLeast(role: Role | null | undefined, minimum: Role): boolean {
  return role != null && ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/** Admins and owners manage members whose current and new role do not exceed their own. */
export function canAssignRole(actor: Role, current: Role | null, next: Role): boolean {
  if (!atLeast(actor, 'admin')) return false;
  if (current && ROLE_RANK[current] > ROLE_RANK[actor]) return false;
  return ROLE_RANK[next] <= ROLE_RANK[actor];
}

/** Roles the actor may hand out. */
export function assignableRoles(actor: Role): Role[] {
  return ALL_ROLES.filter((role) => canAssignRole(actor, null, role));
}
