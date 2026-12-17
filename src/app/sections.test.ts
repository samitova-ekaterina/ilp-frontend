import { expect, it } from 'vitest';
import { MENU, roleOfPath, sectionOf } from './sections';

it.each([
  ['/lessons', 'teacher'],
  ['/lessons/5', 'teacher'],
  ['/students', 'teacher'],
  ['/students/3/homework/new', 'teacher'],
  ['/today', 'learner'],
  ['/today/tasks/1', 'learner'],
  ['/level', 'learner'],
])('takes the page %s for a page of a %s', (path, role) => {
  const result = roleOfPath(path);

  expect(result).toBe(role);
});

it.each(['/library', '/library/upload', '/profile', '/sign-in', '/lessons-archive', '/todayish'])(
  'takes the page %s for a page of no single role',
  (path) => {
    const result = roleOfPath(path);

    expect(result).toBeNull();
  },
);

it('gives a teacher only the sections that work: the lessons and the profile', () => {
  const paths = MENU.teacher.map((section) => section.path);

  expect(paths).toEqual(['/lessons', '/profile']);
});

it('gives a learner only the sections that work: today and the profile', () => {
  const paths = MENU.learner.map((section) => section.path);

  expect(paths).toEqual(['/today', '/profile']);
});

it.each([
  ['/lessons/5', 'teacher', '/lessons'],
  ['/profile', 'teacher', '/profile'],
  ['/profile/name', 'learner', '/profile'],
  ['/today', 'learner', '/today'],
] as const)('takes the page %s of a %s for a page of the section %s', (path, role, section) => {
  const found = sectionOf(path, role);

  expect(found?.path).toBe(section);
});

it.each([
  ['/today', 'teacher'],
  ['/students/7', 'teacher'],
  ['/library', 'learner'],
  ['/profiles', 'learner'],
] as const)('finds no section of the menu for the page %s of a %s', (path, role) => {
  const found = sectionOf(path, role);

  expect(found).toBeUndefined();
});
