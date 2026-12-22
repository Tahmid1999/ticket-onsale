import { SetMetadata } from '@nestjs/common';
import type { Role } from '@prisma/client';

export const ROLE_RANK: Record<Role, number> = {
  owner: 3,
  manager: 2,
  box_office: 1,
  door: 0,
};

// View-as can only lower what the member may do, never raise it.
export function effectiveRole(actual: Role, viewAs?: Role | null): Role {
  if (!viewAs) return actual;
  return ROLE_RANK[viewAs] < ROLE_RANK[actual] ? viewAs : actual;
}

export const ROLES_KEY = 'org_roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export type OrgCtx = {
  memberId: string;
  workspaceId: string;
  role: Role;
  effectiveRole: Role;
  viewAs: Role | null;
  isAdmin: boolean;
};
