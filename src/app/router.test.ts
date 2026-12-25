import { act, cleanup, screen, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import {
  createMemoryRouter,
  type LazyRouteFunction,
  type RouteObject,
  RouterProvider,
} from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasTheTexts } from '../shared/i18n/i18n';
import { silenceTheErrorLog } from '../shared/testing/log';
import { renderWithRequests } from '../shared/testing/render';
import { nobodySignedIn, server, signedInAs, teacherAndLearner } from '../shared/testing/server';
import type { RouteHandle } from './openedRoute';
import { RouteErrorPage } from './RouteErrorPage';
import { router } from './router';
import { forgetTheTextsAskedFor } from './TextsOfThePage';

afterEach(() => {
  vi.restoreAllMocks();
  forgetTheTextsAskedFor();
});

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

function pagesOf(routes: readonly RouteObject[]): RouteObject[] {
  return routes.flatMap((route) => [
    ...(route.path === undefined || route.path === '/' ? [] : [route]),
    ...pagesOf(route.children ?? []),
  ]);
}

const pages = pagesOf(router.routes);

it('gives every page of the router the kind written in the table, and the table has no page more', () => {
  expect(
    Object.fromEntries(
      pages.map(({ path, handle }) => [path, kindOf(handle as RouteHandle | undefined)]),
    ),
  ).toEqual(KINDS);
});

// Opened without the files of its sections: a page that does not wait for one of them would show its names at once.
describe('every page waits for the texts it is written with', () => {
  // The library keeps what one page has brought, and the next one must be seen without it.
  afterEach(() => {
    [i18n.options.ns ?? []]
      .flat()
      .filter((section) => section !== 'common')
      .forEach((section) => i18n.removeResourceBundle('en', section));
    i18n.options.ns = ['common'];
  });

  // What the page asks for and what it reads, when only these sections have their files.
  async function opened(route: RouteObject, there: string[]) {
    const asked = new Set<string>();
    server.resetHandlers();
    server.use(
      (route.handle as RouteHandle | undefined)?.guest === true
        ? nobodySignedIn
        : signedInAs(teacherAndLearner),
      http.get('/api/v1/*', () => HttpResponse.json([])),
      http.get('*/locales/:language/:file', ({ params }) => {
        const section = String(params.file).replace('.json', '');
        asked.add(section);
        return ['common', ...there].includes(section)
          ? undefined
          : new HttpResponse(null, { status: 404 });
      }),
    );
    // The code of the page may be read for the first time here, and that is longer than a test waits for a sight.
    if (route.lazy !== undefined) {
      await (route.lazy as LazyRouteFunction<RouteObject>)();
    }
    const read = vi.spyOn(i18n, 'getFixedT');
    // Its address in the app has a frame around it, and here the page stands alone.
    const alone = createMemoryRouter(
      [
        { ...route, id: undefined, children: undefined, ErrorBoundary: RouteErrorPage },
      ] as RouteObject[],
      { initialEntries: [`/${String(route.path).replaceAll(/:\w+/g, '7')}`] },
    );
    // A page that waits already at the first sight goes on only when the test waits for it too.
    await act(async () => {
      renderWithRequests(createElement(RouterProvider, { router: alone }));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getAllByRole('heading').length).toBeGreaterThan(0));
    const missing = read.mock.calls
      .flatMap(([, names]) => names ?? [])
      .map(String)
      .filter((section) => !hasTheTexts(section));
    cleanup();
    forgetTheTextsAskedFor();
    return { asked: [...asked].filter((section) => section !== 'common'), missing };
  }

  it.each(pages.map((route) => [route.path, route] as const))('%s', async (_, route) => {
    silenceTheErrorLog();

    const without = await opened(route, []);
    const withThem = await opened(route, without.asked);

    expect(without.missing).toEqual([]);
    expect(withThem.missing).toEqual([]);
  });
});
