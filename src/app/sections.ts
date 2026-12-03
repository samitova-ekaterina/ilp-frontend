import type { LucideIcon } from 'lucide-react';
import { BookOpen, CalendarDays, ChartNoAxesColumn, List, User, Users } from 'lucide-react';

export type Role = 'teacher' | 'learner';

export type Section = {
  path: string;
  short: string;
  full: string;
  icon: LucideIcon;
};

const lessons: Section = {
  path: '/lessons',
  short: 'menu.short.lessons',
  full: 'menu.full.lessons',
  icon: CalendarDays,
};
const students: Section = {
  path: '/students',
  short: 'menu.short.students',
  full: 'menu.full.students',
  icon: Users,
};
const library: Section = {
  path: '/library',
  short: 'menu.short.library',
  full: 'menu.full.library',
  icon: BookOpen,
};
const today: Section = {
  path: '/today',
  short: 'menu.short.today',
  full: 'menu.full.today',
  icon: List,
};
const level: Section = {
  path: '/level',
  short: 'menu.short.level',
  full: 'menu.full.level',
  icon: ChartNoAxesColumn,
};
const profile: Section = {
  path: '/profile',
  short: 'menu.short.profile',
  full: 'menu.full.profile',
  icon: User,
};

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
  const roles: Role[] = ['teacher', 'learner'];
  return (
    roles.find((role) => OWN_SECTIONS[role].some((section) => isInside(pathname, section))) ?? null
  );
}
