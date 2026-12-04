import { expect, it } from 'vitest';
import { MENU, roleOfPath } from './sections';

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

it('gives a teacher the lessons, the students, the library and the profile', () => {
  const paths = MENU.teacher.map((section) => section.path);

  expect(paths).toEqual(['/lessons', '/students', '/library', '/profile']);
});

it('gives a learner the daily queue, the library, the level and the profile', () => {
  const paths = MENU.learner.map((section) => section.path);

  expect(paths).toEqual(['/today', '/library', '/level', '/profile']);
});
