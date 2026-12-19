import type { RouteObject } from 'react-router';
import { expect, it } from 'vitest';
import type { RouteHandle } from './openedRoute';
import { router } from './router';

// Who may open each page. A new page must be written here: a page with no kind would be closed to everyone by chance.
const KINDS: Record<string, string> = {
  'sign-in': 'guest',
  'create-account': 'guest',
  'forgot-password': 'for everyone',
  'password-reset': 'for everyone',
  'email-confirmation': 'for everyone',
  lessons: 'teacher',
  'lessons/:lessonId': 'teacher',
  students: 'teacher',
  'students/:studentId': 'teacher',
  'students/:studentId/proposals/:proposalId': 'teacher',
  'students/:studentId/homework/new': 'teacher',
  library: 'signed in',
  'library/upload': 'signed in',
  'library/materials/:materialId/split': 'signed in',
  'library/materials/:materialId/report': 'signed in',
  'library/materials/:materialId/flagged': 'signed in',
  'library/exercises/:exerciseId/presentation': 'signed in',
  today: 'learner',
  'today/tasks/:taskId': 'learner',
  level: 'learner',
  profile: 'signed in',
  'profile/name': 'signed in',
  'profile/email': 'signed in',
  'profile/password': 'signed in',
  'profile/language': 'signed in',
  'profile/time-zone': 'signed in',
  'profile/groups': 'learner',
  '*': 'signed in',
};

function kindOf(handle: RouteHandle | undefined): string {
  if (handle?.guest === true) {
    return 'guest';
  }
  if (handle?.forEveryone === true) {
    return 'for everyone';
  }
  return handle?.role ?? 'signed in';
}

function pagesOf(routes: readonly RouteObject[]): [string, string][] {
  return routes.flatMap((route) => [
    ...(route.path === undefined || route.path === '/'
      ? []
      : [[route.path, kindOf(route.handle as RouteHandle | undefined)] as [string, string]]),
    ...pagesOf(route.children ?? []),
  ]);
}

it('gives every page of the router the kind written in the table, and the table has no page more', () => {
  const pages = Object.fromEntries(pagesOf(router.routes));

  expect(pages).toEqual(KINDS);
});
