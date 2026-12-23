import { create } from 'zustand';
import type { MeResponse } from '../models/api';
import { type Role, ROLES } from '../models/role';
import { rolesOf } from './me';

const REMEMBERED_ROLE = 'ilp.role';
const REMEMBERED_SECTION = 'ilp.section';

// The page a role opens with, when the device remembers no section of it.
export const HOME_OF_ROLE: Record<Role, string> = { teacher: '/lessons', learner: '/today' };

export type RoleMemory = { role: Role | null; section: string | null };

type CurrentRoleState = RoleMemory & {
  chooseRole: (role: Role) => void;
  // The section opened and the role it is opened in: another tab may have remembered another pair meanwhile.
  openSection: (role: Role, section: string) => void;
};

// A browser may refuse to keep anything, in a private window for example: then nothing is remembered.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// The device is compared, not the copy of this tab: the other tabs write there too.
function write(key: string, value: string): void {
  if (read(key) === value) {
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing to do: the choice still works until the page is closed.
  }
}

// Only the codes of the role and of the section are kept on the device, never the e-mail or the name.
export function rememberedOnTheDevice(): RoleMemory {
  const role = read(REMEMBERED_ROLE);
  return {
    role: ROLES.find((known) => known === role) ?? null,
    section: read(REMEMBERED_SECTION),
  };
}

export const useCurrentRole = create<CurrentRoleState>()((set) => ({
  ...rememberedOnTheDevice(),
  chooseRole: (role) => {
    write(REMEMBERED_ROLE, role);
    set({ role });
  },
  openSection: (role, section) => {
    write(REMEMBERED_ROLE, role);
    write(REMEMBERED_SECTION, section);
    set({ role, section });
  },
}));

// The first wished role the user has; on a new device a user with both roles is a teacher, the first of ROLES.
export function currentRoleOf(user: MeResponse, ...wished: (Role | null)[]): Role | null {
  const roles = rolesOf(user);
  const own = new Set<Role | null>(roles);
  return wished.find((role) => own.has(role)) ?? roles[0] ?? null;
}
