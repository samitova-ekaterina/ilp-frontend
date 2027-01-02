import type { LucideIcon } from 'lucide-react';
import { Book, Calendar, ChartNoAxesColumn, UserRound, UsersRound } from 'lucide-react';
import { type Role, ROLES } from '../shared/models/role';
import { LIBRARY_PATH } from '../shared/services/libraryPaths';
import { isUnder } from '../shared/services/thePage';

export type Section = {
  path: string;
  title: string;
  icon: LucideIcon;
};

const lessons: Section = { path: '/lessons', title: 'menu.lessons', icon: Calendar };
const students: Section = { path: '/students', title: 'menu.students', icon: UsersRound };
const today: Section = { path: '/today', title: 'menu.today', icon: Calendar };
const library: Section = { path: LIBRARY_PATH, title: 'menu.library', icon: Book };
const level: Section = { path: '/level', title: 'menu.level', icon: ChartNoAxesColumn };
const profile: Section = { path: '/profile', title: 'menu.profile', icon: UserRound };

// Only the sections that work: the branch of each other section adds it here with its pages.
export const MENU: Record<Role, readonly Section[]> = {
  teacher: [lessons, library, profile],
  learner: [today, library, profile],
};

const OWN_SECTIONS: Record<Role, readonly Section[]> = {
  teacher: [lessons, students],
  learner: [today, level],
};

function isInside(pathname: string, section: Section): boolean {
  return isUnder(pathname, section.path);
}

export function roleOfPath(pathname: string): Role | null {
  return (
    ROLES.find((role) => OWN_SECTIONS[role].some((section) => isInside(pathname, section))) ?? null
  );
}

// The section of the menu of the role that the page belongs to, if the menu has one.
export function sectionOf(pathname: string, role: Role): Section | undefined {
  return MENU[role].find((section) => isInside(pathname, section));
}
