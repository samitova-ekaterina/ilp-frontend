import { test as base, expect } from '@playwright/test';
import type { FindAllResponse } from '../src/shared/models/api/index.ts';

const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

// The repository holds no server, so the tests answer the requests of the application themselves.
export const test = base.extend<{ preparedServer: void }>({
  preparedServer: [
    async ({ page }, use) => {
      const unprepared: string[] = [];
      await page.route('**/api/**', (route) => {
        unprepared.push(route.request().url());
        return route.abort();
      });
      await page.route('**/api/v1/languages', (route) => route.fulfill({ json: languages }));
      await use();
      expect(unprepared, 'requests no test has prepared an answer for').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const PAGES = [
  { path: '/sign-in', heading: 'Sign in' },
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
