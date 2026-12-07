import { test as base, expect } from '@playwright/test';
import type { FindAllResponse, MeResponse, Problem } from '../src/shared/models/api/index.ts';

const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

// A person with both roles may open every page, so a test of a page needs no person of its own.
export const teacherAndLearner: MeResponse = {
  displayName: 'Anna Kowalska',
  email: 'both@example.com',
  emailConfirmed: true,
  interfaceLanguage: 'en',
  roles: ['teacher', 'learner'],
  statisticsConsentQuestionPending: false,
  timeZone: 'Europe/Vilnius',
};

export const learner: MeResponse = { ...teacherAndLearner, roles: ['learner'] };

export const GUEST = null;

const nobodySignedIn: Problem = {
  code: 'auth.unauthenticated',
  detail: 'Sign in to continue.',
  requestId: 'prepared-request',
  status: 401,
  title: 'Unauthorized',
};

type Fixtures = {
  // Who has signed in: a test or a group of tests names another person with test.use({ person }).
  person: MeResponse | null;
  preparedServer: void;
};

// The repository holds no server, so the tests answer the requests of the application themselves.
export const test = base.extend<Fixtures>({
  person: [teacherAndLearner, { option: true }],
  preparedServer: [
    async ({ page, person }, use) => {
      const unprepared: string[] = [];
      await page.route('**/api/**', (route) => {
        unprepared.push(route.request().url());
        return route.abort();
      });
      await page.route('**/api/v1/languages', (route) => route.fulfill({ json: languages }));
      await page.route('**/api/v1/users/me', (route) =>
        person === GUEST
          ? route.fulfill({ status: 401, json: nobodySignedIn })
          : route.fulfill({ json: person }),
      );
      await use();
      expect(unprepared, 'requests no test has prepared an answer for').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const GUEST_PAGES = [{ path: '/sign-in', heading: 'Sign in' }] as const;

export const PAGES = [
  { path: '/lessons', heading: 'Lessons' },
  { path: '/lessons/5', heading: 'Lesson summary' },
  { path: '/students', heading: 'Students' },
  { path: '/students/7', heading: 'Student card' },
  { path: '/students/7/proposals/3', heading: 'Adaptation proposal with rationale' },
  { path: '/students/7/homework/new', heading: 'Homework assignment' },
  { path: '/library', heading: "Author's library" },
  { path: '/library/upload', heading: 'Material upload' },
  { path: '/library/materials/2/split', heading: 'Document split' },
  { path: '/library/materials/2/report', heading: 'Parsing report' },
  { path: '/library/materials/2/flagged', heading: 'Confirmation of flagged items' },
  { path: '/library/exercises/9/presentation', heading: 'Exercise presentation' },
  { path: '/today', heading: 'Daily queue' },
  { path: '/today/tasks/4', heading: 'Task and answer result' },
  { path: '/level', heading: 'My level' },
  { path: '/profile', heading: 'Profile and settings' },
] as const;
