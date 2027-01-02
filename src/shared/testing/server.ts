import { readFile } from 'node:fs/promises';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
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
} from '../models/api';

export const LANGUAGES_PATH = '/api/v1/languages';
export const ME_PATH = '/api/v1/users/me';
export const LEARNING_LINKS_PATH = '/api/v1/learning-links';
export const COUNTRIES_PATH = '/api/v1/countries';
export const POLICY_PATH = '/api/v1/policy-versions/current';
export const CEFR_LEVELS_PATH = '/api/v1/cefr-levels';
export const STUDY_LANGUAGES_PATH = '/api/v1/study-languages';
export const UPLOAD_LIMITS_PATH = '/api/v1/upload-limits';
export const MATERIALS_PATH = '/api/v1/materials';
export const REPORT_PATH = '/api/v1/materials/:id/parsing-report';
export const PLACES_PATH = '/api/v1/materials/:id/flagged-places';
export const EXERCISES_PATH = '/api/v1/materials/:id/exercises';
export const LEVEL_COUNTS_PATH = '/api/v1/material-level-counts';

export const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

export const countries: CountryResponse[] = [
  { code: 'LT', consentAge: 14, name: 'Lithuania' },
  { code: 'PL', consentAge: 16, name: 'Poland' },
];

export const cefrLevels: CefrLevelResponse[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((name) => ({
  name,
}));

export const studyLanguages: LanguageResponse[] = [{ code: 'en', name: 'English' }];

export const uploadLimits: UploadLimitsResponse = {
  maxFileSizeBytes: 50 * 1024 * 1024,
  maxPageCount: 30,
};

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

// A material of the library that is parsed and has nothing to check, unless the test says otherwise.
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

export function pageOfMaterials(
  content: MaterialSummaryResponse[],
  number = 0,
  totalPages = 1,
): PagedModelMaterialSummaryResponse {
  return { content, page: { number, size: 20, totalElements: content.length, totalPages } };
}

export function countedByLevel(materials: MaterialSummaryResponse[]): MaterialLevelCountResponse[] {
  const levels = [...new Set(materials.map(({ level }) => level))];
  return levels.map((level) => ({
    level,
    count: materials.filter((material) => material.level === level).length,
  }));
}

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
  // So does the page Upload material.
  http.get(CEFR_LEVELS_PATH, () => HttpResponse.json(cefrLevels)),
  http.get(STUDY_LANGUAGES_PATH, () => HttpResponse.json(studyLanguages)),
  http.get(UPLOAD_LIMITS_PATH, () => HttpResponse.json(uploadLimits)),
  // An empty library: a test of the library prepares its own materials.
  http.get(MATERIALS_PATH, () => HttpResponse.json(pageOfMaterials([]))),
  http.get(LEVEL_COUNTS_PATH, () => HttpResponse.json([])),
  http.get(REPORT_PATH, () => HttpResponse.json(theReport())),
  http.get(PLACES_PATH, () => HttpResponse.json(thePlaces([aPlace('place-1')]))),
  http.post(MATERIALS_PATH, () => HttpResponse.json(material, { status: 201 })),
);
