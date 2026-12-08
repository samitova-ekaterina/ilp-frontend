import { create } from 'zustand';
import type { Role } from '../shared/models/role';

type MenuRoleState = {
  role: Role;
  remember: (role: Role) => void;
};

// A person with both roles sees the menu of the role whose page was opened last.
export const useMenuRole = create<MenuRoleState>()((set) => ({
  role: 'teacher',
  remember: (role) => set({ role }),
}));
