import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { keepTheAnswers } from './answers.ts';
import { countThePresses, repeatThePressesLost } from './presses.ts';
import type {
  CefrLevelResponse,
  CountryResponse,
  FindAllResponse,
  FlaggedPlace,
  FlaggedPlacesResponse,
  LanguageResponse,
  MaterialLevelCountResponse,
  MaterialResponse,
  MaterialSummaryResponse,
  MeResponse,
  PagedModelMaterialSummaryResponse,
  ParsingReportResponse,
  PolicyVersionResponse,
  Problem,
  UploadLimitsResponse,
} from '../src/shared/models/api/index.ts';

const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

export const countries: CountryResponse[] = [
  { code: 'LT', consentAge: 14, name: 'Lithuania' },
  { code: 'PL', consentAge: 16, name: 'Poland' },
];

const cefrLevels: CefrLevelResponse[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((name) => ({
  name,
}));

const studyLanguages: LanguageResponse[] = [{ code: 'en', name: 'English' }];

const uploadLimits: UploadLimitsResponse = { maxFileSizeBytes: 50 * 1024 * 1024, maxPageCount: 30 };

// Long enough to scroll in its box on a phone and on a computer.
export const policy: PolicyVersionResponse = {
  versionNumber: '1.1',
  effectiveFrom: '2026-12-10',
  policyText: Array.from(
    { length: 8 },
    (_, index) => `${index + 1}. A section of the terms of use and of the personal data policy.`,
  ).join('\n\n'),
};

// A user with both roles may open every page, so a test of a page needs no user of its own.
export const teacherAndLearner: MeResponse = {
  displayName: 'Anna Kowalska',
  email: 'both@example.com',
  ageGroup: 'adult',
  emailConfirmed: true,
  interfaceLanguage: 'en',
  roles: ['teacher', 'learner'],
  statisticsConsent: false,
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
  // Who has signed in: a test or a group of tests names another user with test.use({ user }).
  user: MeResponse | null;
  preparedServer: void;
};

// What the server answers to an upload it has taken.
export const material: MaterialResponse = {
  id: 'material-1',
  name: 'Travel',
  audience: 'students',
  level: 'A2',
  studyLanguage: 'en',
  status: 'processing',
  state: 'queued',
  outcome: null,
  pageCount: 2,
  sizeBytes: 1000,
  uploadedAt: '2026-12-30T10:00:00Z',
};

// What the page Upload material asks for as it opens; another tab of a test needs the answers too.
export async function withTheListsOfTheUpload(page: Page): Promise<void> {
  await page.route('**/api/v1/cefr-levels', (route) => route.fulfill({ json: cefrLevels }));
  await page.route('**/api/v1/study-languages', (route) => route.fulfill({ json: studyLanguages }));
  await page.route('**/api/v1/upload-limits', (route) => route.fulfill({ json: uploadLimits }));
}

// A material that is parsed and has nothing to check, unless the test says otherwise.
export function inTheLibrary(
  name: string,
  other: Partial<MaterialSummaryResponse> = {},
): MaterialSummaryResponse {
  return {
    id: `id-of-${name}`,
    name,
    level: 'A2',
    status: 'parsed',
    state: null,
    outcome: null,
    exerciseCount: 3,
    pendingFlagCount: 0,
    approvedExerciseCount: 0,
    canDelete: true,
    ...other,
  };
}

// A material in each state the library can show, in the order of the server.
export const everyState: MaterialSummaryResponse[] = [
  inTheLibrary('Food', { level: 'A1', exerciseCount: 0 }),
  inTheLibrary('Family', { level: 'A1', pendingFlagCount: 2 }),
  inTheLibrary('Clothes worksheet', { status: 'processing', state: 'parsing' }),
  inTheLibrary('Past Simple'),
  inTheLibrary('Travel', { level: 'B1', status: 'not_parsed', outcome: 'timed_out' }),
  inTheLibrary('Weather', { level: 'B1', status: 'processing', state: 'queued' }),
  inTheLibrary('Notes', { level: null }),
];

// The report of a material with places to check, as on the frame of the design, unless the test says otherwise.
export function theReport(other: Partial<ParsingReportResponse> = {}): ParsingReportResponse {
  return {
    id: 'id-of-Clothes',
    name: 'Clothes worksheet',
    exerciseCount: 6,
    pendingFlagCount: 5,
    readyExerciseCount: 3,
    approvedExerciseCount: 0,
    canDelete: true,
    tasks: { total: 20, recognized: 15, flagged: 5, notParsed: 0 },
    reasons: [
      { reason: 'multiple_answers', pendingFlagCount: 2 },
      { reason: 'key_not_matched', pendingFlagCount: 2 },
      { reason: 'example_instead_of_answer', pendingFlagCount: 1 },
    ],
    pagesWithoutText: [],
    ...other,
  };
}

// A place of the document with an answer to look at, unless the test says otherwise.
export function aPlace(id: string, other: Partial<FlaggedPlace> = {}): FlaggedPlace {
  return {
    id,
    reason: 'multiple_answers',
    checked: false,
    actions: ['confirm', 'correct', 'exclude'],
    page: 2,
    placeInTask: 'g1',
    originalValue: null,
    task: {
      number: 5,
      text: 'It was a party, so she ___ her best dress.',
      body: { parts: [{ id: 'g1', key: ['wore', 'put on'], position: 23, isExample: false }] },
    },
    content: null,
    exercise: {
      id: 'exercise-2',
      number: '2',
      title: null,
      instruction: 'Complete the sentences.',
      hasType: true,
      status: 'draft',
    },
    ...other,
  };
}

// The numbers follow from the places, as the server counts them.
export function thePlaces(places: FlaggedPlace[], readyExerciseCount = 3): FlaggedPlacesResponse {
  const pendingFlagCount = places.filter(
    ({ checked, exercise }) => !checked && exercise.hasType,
  ).length;
  return { places, pendingFlagCount, readyExerciseCount };
}

// The places of a parsed material: what is changed in the list later comes with the next reading.
export async function withThePlaces(page: Page, places: FlaggedPlace[]): Promise<void> {
  await page.route('**/api/v1/materials/*/flagged-places', (route) =>
    route.fulfill({ json: thePlaces(places) }),
  );
}

// What the server tells of a parsed material: what is changed in the answer later comes with the next reading.
export async function withTheReport(page: Page, report: ParsingReportResponse): Promise<void> {
  await page.route('**/api/v1/materials/*/parsing-report', (route) =>
    route.fulfill({ json: report }),
  );
}

// The library of the server, in pages of 20; what is changed in the list later comes with the next answer.
export async function withTheLibrary(page: Page, materials: MaterialSummaryResponse[]) {
  await page.route(/\/api\/v1\/materials\?/, (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'));
    const answer: PagedModelMaterialSummaryResponse = {
      content: materials.slice(number * 20, (number + 1) * 20),
      page: {
        number,
        size: 20,
        totalElements: materials.length,
        totalPages: Math.ceil(materials.length / 20),
      },
    };
    return route.fulfill({ json: answer });
  });
  // Asked about again and again while a material is in the queue or parsed now.
  await page.route(/\/api\/v1\/materials\/[^/?]+$/, (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1)!);
    const one = materials.find((its) => its.id === id);
    if (one === undefined) {
      return route.fulfill({ status: 404, json: { code: 'common.not-found', requestId: 'r' } });
    }
    const { level, name, outcome, state, status } = one;
    return route.fulfill({
      json: { ...material, id, level, name, outcome, state, status },
      headers: status === 'processing' ? { 'Retry-After': '1' } : {},
    });
  });
  await page.route(/\/api\/v1\/material-level-counts/, (route) => {
    const counts: MaterialLevelCountResponse[] = [
      ...new Set(materials.map(({ level }) => level)),
    ].map((level) => ({
      level,
      count: materials.filter((one) => one.level === level).length,
    }));
    return route.fulfill({ json: counts });
  });
}

// The repository holds no server, so the tests answer the requests of the application themselves.
export const test = base.extend<Fixtures>({
  user: [teacherAndLearner, { option: true }],
  preparedServer: [
    async ({ page, context, user, browserName }, use, info) => {
      await keepTheAnswers(context);
      if (browserName === 'firefox') {
        await countThePresses(context);
        repeatThePressesLost(page, () => {
          const type = 'a press lost by Firefox';
          info.annotations.push({ type, description: page.url() });
          // The list of a run shows no annotations, and how often it happens is worth seeing.
          console.log(`${type}: ${info.titlePath.join(' > ')}`);
        });
      }
      const unprepared: string[] = [];
      await page.route('**/api/**', (route) => {
        unprepared.push(route.request().url());
        return route.abort();
      });
      await page.route('**/api/v1/languages', (route) => route.fulfill({ json: languages }));
      // A learner without learning links: a test of the links prepares its own answer after this one.
      await page.route('**/api/v1/learning-links', (route) => route.fulfill({ json: [] }));
      await page.route('**/api/v1/countries', (route) => route.fulfill({ json: countries }));
      await page.route('**/api/v1/policy-versions/current', (route) =>
        route.fulfill({ json: policy }),
      );
      await withTheListsOfTheUpload(page);
      await withTheLibrary(page, everyState);
      await withTheReport(page, theReport());
      await withThePlaces(page, [aPlace('place-1')]);
      await page.route('**/api/v1/users/me', (route) =>
        user === GUEST
          ? route.fulfill({ status: 401, json: nobodySignedIn })
          : route.fulfill({ json: user }),
      );
      // In place of a lost font comes the page with the code 200, and nothing else would tell of it; a lost script gets 404.
      const lost: string[] = [];
      context.on('response', (answer) => {
        const { pathname } = new URL(answer.url());
        const isPage = answer.headers()['content-type']?.startsWith('text/html');
        if (pathname.startsWith('/assets/') && (isPage || answer.status() === 404)) {
          lost.push(pathname);
        }
      });
      await use();
      expect(unprepared, 'requests no test has prepared an answer for').toEqual([]);
      expect(lost, 'files that a page asks for and the site does not have').toEqual([]);
    },
    { auto: true },
  ],
});

type Box = { x: number; y: number; width: number; height: number };

const ALL_SIDES = ['x', 'y', 'width', 'height'] as const;

// Nothing has moved it and its size is the same. Browsers count in fractions of a pixel, so each of the four numbers is
// compared within half a pixel, and a failure names the one that differs. A test names fewer where a move is meant.
export async function expectTheSamePlace(
  element: Locator,
  before: Box,
  sides: readonly (keyof Box)[] = ALL_SIDES,
): Promise<void> {
  const now = (await element.boundingBox())!;
  for (const side of sides) {
    expect(now[side], `${side} of the element`).toBeCloseTo(before[side], 0);
  }
}

export { expect };

// The pages of the links from letters open for everyone: they are checked for a guest and for a signed-in user.
const PAGES_FOR_EVERYONE = [
  { path: '/password-reset', heading: 'New password' },
  { path: '/email-confirmation', heading: 'E-mail confirmation' },
] as const;

// Opens the last address with the others behind it in the history, as after a reload; their files are not loaded yet.
export async function openWithHistory(page: Page, addresses: string[]): Promise<void> {
  const last = addresses.at(-1) ?? '/';
  expect(last, 'the last address is only a path').not.toMatch(/[?#]/);
  await page.addInitScript(
    ({ all, opened }) => {
      // Only a tab just opened has no state: the router gives each entry its own.
      if (window.location.pathname !== opened || window.history.state !== null) {
        return;
      }
      all.forEach((address, idx) => {
        const state = { usr: null, key: `entry-${idx}`, idx };
        if (idx === 0) {
          window.history.replaceState(state, '', address);
        } else {
          window.history.pushState(state, '', address);
        }
      });
    },
    { all: addresses, opened: last },
  );
  await page.goto(last);
}

export const GUEST_PAGES = [
  { path: '/sign-in', heading: 'Sign in' },
  { path: '/create-account', heading: 'Create account' },
  { path: '/forgot-password', heading: 'Forgot password' },
  ...PAGES_FOR_EVERYONE,
] as const;

export const PAGES = [
  { path: '/lessons', heading: 'Lessons' },
  { path: '/lessons/5', heading: 'Lesson summary' },
  { path: '/students', heading: 'Students' },
  { path: '/students/7', heading: 'Student card' },
  { path: '/students/7/proposals/3', heading: 'Adaptation proposal with rationale' },
  { path: '/students/7/homework/new', heading: 'Homework assignment' },
  { path: '/library', heading: 'Library' },
  { path: '/library/upload', heading: 'Upload material' },
  { path: '/library/materials/2/split', heading: 'Document split' },
  { path: '/library/materials/2/report', heading: 'Clothes worksheet' },
  { path: '/library/materials/2/flagged', heading: 'Flagged places' },
  { path: '/library/exercises/9/presentation', heading: 'Exercise presentation' },
  { path: '/today', heading: 'Today' },
  { path: '/today/tasks/4', heading: 'Task and answer result' },
  { path: '/level', heading: 'Level' },
  { path: '/profile', heading: 'Profile' },
  { path: '/profile/name', heading: 'Name' },
  { path: '/profile/language', heading: 'Language' },
  { path: '/profile/time-zone', heading: 'Time zone' },
  { path: '/profile/groups', heading: 'My groups' },
  ...PAGES_FOR_EVERYONE,
] as const;

// The real server gives the anti-forgery token with any answer; a changing request of a test needs it in the browser.
export async function withTheToken(
  page: Page,
  value = 'token-of-the-prepared-server',
): Promise<void> {
  await page.context().addCookies([{ name: 'XSRF-TOKEN', value, url: 'http://localhost:4173' }]);
}

export async function comesBackToTheTab(page: Page): Promise<void> {
  for (const state of ['hidden', 'visible']) {
    await page.evaluate((visibility) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });
      // As in a browser, where the event goes on to the window.
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }, state);
  }
}

// React puts off its work through this channel, so late messages stand for a browser that is busy with something else.
export async function inABusyBrowser(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const AsItIs = window.MessageChannel;
    window.MessageChannel = class extends AsItIs {
      constructor() {
        super();
        const post = this.port2.postMessage.bind(this.port2);
        this.port2.postMessage = (message: unknown) => void setTimeout(() => post(message), 40);
      }
    };
  });
}
