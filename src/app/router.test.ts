import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

// Every section of the texts named in the code of the page, by the page itself or by what it is made of.
function sectionsOfTheTexts(file: string, seen = new Set<string>()): Set<string> {
  const path = ['.tsx', '.ts', ''].map((end) => `${file}${end}`).find((name) => existsSync(name));
  if (path === undefined || seen.has(path) || !/\.tsx?$/.test(path)) {
    return new Set();
  }
  seen.add(path);
  const code = readFileSync(path, 'utf8');
  const own = [...code.matchAll(/useTranslation\(([^)]*)\)/g)].flatMap(([, names = '']) =>
    [...names.matchAll(/'([\w-]+)'/g)].map(([, name = '']) => name),
  );
  const inner = [...code.matchAll(/from '(\.[^']+)'/g)].flatMap(([, name = '']) => [
    ...sectionsOfTheTexts(join(dirname(path), name), seen),
  ]);
  return new Set([...own, ...inner].filter((name) => name !== 'common'));
}

it('waits with every page for the texts of the sections the page is written with', () => {
  const pages = [
    ...readFileSync('src/app/router.tsx', 'utf8').matchAll(
      /page\(\s*\(\) => import\('\.\.\/([^']+)'\)(?:,\s*'(\w+)')?/g,
    ),
  ].map(([, file = '', texts]) => ({ file, texts: texts === undefined ? [] : [texts] }));

  expect(pages.length).toBeGreaterThan(20);
  expect(
    pages.map(({ file }) => ({ file, texts: [...sectionsOfTheTexts(join('src', file))] })),
  ).toEqual(pages);
});
