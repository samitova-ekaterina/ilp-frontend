import { create } from 'zustand';
import type { MeResponse } from '../models/api';
import { type Role, ROLES, rolesOf } from '../models/role';
import { currentSession } from './request';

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
// Not kept, in a full storage for example, the choice still works until the page is closed.
function write(key: string, value: string): boolean {
  if (read(key) === value) {
    return true;
  }
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// Whether the device has kept the last choice of this tab: otherwise what it keeps is older than the memory here.
let kept = true;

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
    kept = write(REMEMBERED_ROLE, role);
    set({ role });
  },
  openSection: (role, section) => {
    const roleKept = write(REMEMBERED_ROLE, role);
    kept = write(REMEMBERED_SECTION, section) && roleKept;
    set({ role, section });
  },
}));

let readFor: symbol | null = null;

// The other tabs write to the device after this one has read it, so it is read again once for each session: when it
// opens, before the other tabs hear of it, go back to their own pages and write there.
// Where the browser has kept nothing, or not the last choice, the tab goes on with its own memory.
export function takeWhatTheDeviceRemembers(): void {
  if (readFor === currentSession()) {
    return;
  }
  readFor = currentSession();
  const memory = rememberedOnTheDevice();
  if (kept && memory.role !== null) {
    useCurrentRole.setState(memory);
  }
}

// The first wished role the user has; on a new device a user with both roles is a teacher, the first of ROLES.
export function currentRoleOf(user: MeResponse, ...wished: (Role | null)[]): Role | null {
  const roles = rolesOf(user);
  const own = new Set<Role | null>(roles);
  return wished.find((role) => own.has(role)) ?? roles[0] ?? null;
}
