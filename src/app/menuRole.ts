import { create } from 'zustand';
import type { Role } from './sections';

type MenuRoleState = {
  role: Role;
  remember: (role: Role) => void;
};

// Until sign-in exists nobody has a role, so the menu follows the page that was opened last.
export const useMenuRole = create<MenuRoleState>()((set) => ({
  role: 'teacher',
  remember: (role) => set({ role }),
}));
