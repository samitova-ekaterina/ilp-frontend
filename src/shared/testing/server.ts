import { readFile } from 'node:fs/promises';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type {
  CountryResponse,
  FindAllResponse,
  MeResponse,
  PolicyVersionResponse,
  Problem,
} from '../models/api';

export const LANGUAGES_PATH = '/api/v1/languages';
export const ME_PATH = '/api/v1/users/me';
export const LEARNING_LINKS_PATH = '/api/v1/learning-links';
export const COUNTRIES_PATH = '/api/v1/countries';
export const POLICY_PATH = '/api/v1/policy-versions/current';

export const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

export const countries: CountryResponse[] = [
  { code: 'LT', consentAge: 14, name: 'Lithuania' },
  { code: 'PL', consentAge: 16, name: 'Poland' },
];

export const policy: PolicyVersionResponse = {
  versionNumber: '1.1',
  effectiveFrom: '2026-12-10',
  policyText: 'Your account.\n\nStatistics.',
};

export const teacher: MeResponse = {
  displayName: 'Anna Kowalska',
  email: 'teacher@example.com',
  ageGroup: 'adult',
  emailConfirmed: true,
  interfaceLanguage: 'en',
  roles: ['teacher'],
  statisticsConsent: false,
  statisticsConsentQuestionPending: false,
  timeZone: 'Europe/Vilnius',
};

export const learner: MeResponse = {
  displayName: null,
  email: 'learner@example.com',
  ageGroup: 'adult',
  emailConfirmed: false,
  interfaceLanguage: 'ru',
  roles: ['learner'],
  statisticsConsent: false,
  statisticsConsentQuestionPending: false,
  timeZone: 'Europe/Vilnius',
};

// A learner with a name and a confirmed address, as on the frames of the profile.
export const liza: MeResponse = {
  ...learner,
  displayName: 'Liza',
  email: 'liza@example.com',
  emailConfirmed: true,
  interfaceLanguage: 'en',
};

// A learner of 14-17: no role of a teacher can be asked for.
export const minorLearner: MeResponse = {
  ...learner,
  email: 'minor@example.com',
  ageGroup: '14-17',
  interfaceLanguage: 'en',
};

export const teacherAndLearner: MeResponse = {
  ...teacher,
  email: 'both@example.com',
  roles: ['teacher', 'learner'],
};

export function problem(status: number, code: string): Problem {
  return {
    code,
    detail: `The prepared answer ${status}.`,
    requestId: 'prepared-request',
    status,
    title: code,
  };
}

// The files of interface texts are given to the tests as they are, so a test sees the texts a user sees.
const interfaceTexts = http.get('/locales/:language/:file', async ({ params }) => {
  try {
    const text = await readFile(`public/locales/${params.language}/${params.file}`, 'utf8');
    return HttpResponse.json(JSON.parse(text));
  } catch {
    return new HttpResponse(null, { status: 404 });
  }
});

export function signedInAs(user: MeResponse) {
  return http.get(ME_PATH, () => HttpResponse.json(user));
}

export const nobodySignedIn = http.get(ME_PATH, () =>
  HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
);

export const server = setupServer(
  interfaceTexts,
  // The real server gives the anti-forgery token with any answer; the prepared one gives it here.
  http.get(LANGUAGES_PATH, () => {
    document.cookie = 'XSRF-TOKEN=token-of-the-prepared-server; Path=/';
    return HttpResponse.json(languages);
  }),
  // A learner without links: a test of the links prepares its own answer.
  http.get(LEARNING_LINKS_PATH, () => HttpResponse.json([])),
  // The page Create account asks for both as it opens: a test of that page prepares its own answers.
  http.get(COUNTRIES_PATH, () => HttpResponse.json(countries)),
  http.get(POLICY_PATH, () => HttpResponse.json(policy)),
);
