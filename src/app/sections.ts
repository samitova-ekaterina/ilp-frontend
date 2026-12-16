import type { LucideIcon } from 'lucide-react';
import { Book, Calendar, ChartNoAxesColumn, UserRound, UsersRound } from 'lucide-react';
import { type Role, ROLES } from '../shared/models/role';

export type Section = {
  path: string;
  title: string;
  icon: LucideIcon;
};

const lessons: Section = { path: '/lessons', title: 'menu.lessons', icon: Calendar };
const students: Section = { path: '/students', title: 'menu.students', icon: UsersRound };
const library: Section = { path: '/library', title: 'menu.library', icon: Book };
const today: Section = { path: '/today', title: 'menu.today', icon: Calendar };
const level: Section = { path: '/level', title: 'menu.level', icon: ChartNoAxesColumn };
const profile: Section = { path: '/profile', title: 'menu.profile', icon: UserRound };

export const MENU: Record<Role, readonly Section[]> = {
  teacher: [lessons, students, library, profile],
  learner: [today, library, level, profile],
};

const OWN_SECTIONS: Record<Role, readonly Section[]> = {
  teacher: [lessons, students],
  learner: [today, level],
};

function isInside(pathname: string, section: Section): boolean {
  return pathname === section.path || pathname.startsWith(`${section.path}/`);
}

export function roleOfPath(pathname: string): Role | null {
  return (
    ROLES.find((role) => OWN_SECTIONS[role].some((section) => isInside(pathname, section))) ?? null
  );
}
