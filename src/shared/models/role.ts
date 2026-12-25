import type { MeResponse } from './api';

export type Role = 'teacher' | 'learner';

export const ROLES: readonly Role[] = ['teacher', 'learner'];

export function rolesOf(user: MeResponse): Role[] {
  return ROLES.filter((role) => user.roles.includes(role));
}
