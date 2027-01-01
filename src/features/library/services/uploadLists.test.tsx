import { renderHook, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it, vi } from 'vitest';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  CEFR_LEVELS_PATH,
  cefrLevels,
  problem,
  server,
  STUDY_LANGUAGES_PATH,
  studyLanguages,
  UPLOAD_LIMITS_PATH,
  uploadLimits,
} from '../../../shared/testing/server';
import { useCefrLevels } from './cefrLevels';
import { firstStudyLanguage, rememberTheStudyLanguage, useStudyLanguages } from './studyLanguages';
import { useUploadLimits, valuesOfTheLimits } from './uploadLimits';

afterEach(() => {
  vi.restoreAllMocks();
});

type Reading = () => { isSuccess: boolean; isError: boolean; data?: unknown; error: unknown };

// The names in the store of requests are written out: two lists under one name would take each other's place.
const READINGS: [string, Reading, string, string[], unknown][] = [
  ['the levels', useCefrLevels, CEFR_LEVELS_PATH, ['cefr-levels'], cefrLevels],
  [
    'the study languages',
    useStudyLanguages,
    STUDY_LANGUAGES_PATH,
    ['study-languages'],
    studyLanguages,
  ],
  ['the limits', useUploadLimits, UPLOAD_LIMITS_PATH, ['upload-limits'], uploadLimits],
];

it.each(READINGS)(
  'gives %s of the server and does not ask for them again on the next opening',
  async (_, useReading, path, _key, answer) => {
    let asked = 0;
    server.events.on('request:start', ({ request }) => {
      asked += new URL(request.url).pathname === path ? 1 : 0;
    });
    const requests = newRequests();
    const open = () =>
      renderHook(useReading, { wrapper: ({ children }) => withRequests(children, requests) });
    const first = open();
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();

    const second = open();

    expect(second.result.current.data).toEqual(answer);
    expect(asked).toBe(1);
  },
);

it.each(READINGS)(
  'reports a failure of the reading of %s to the page and marks it as told there',
  async (_, useReading, path, key) => {
    server.use(http.get(path, () => HttpResponse.json(problem(404, 'not-found'), { status: 404 })));
    const requests = newRequests();
    const { result } = renderHook(useReading, {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(result.current.error).toMatchObject({ status: 404 });
    expect(requests.getQueryCache().find({ queryKey: key })?.meta).toEqual({
      failureShownByThePage: true,
    });
  },
);

const MEGABYTE = 1024 * 1024;

it.each([
  ['a whole number of megabytes', 50 * MEGABYTE, 'en', '50'],
  ['a part of a megabyte, with the point of English', 1.5 * MEGABYTE, 'en', '1.5'],
  ['a part of a megabyte, with the comma of Russian', 1.5 * MEGABYTE, 'ru', '1,5'],
  ['a size between two tenths, rounded down', 50.19 * MEGABYTE, 'en', '50.1'],
])('names %s', async (_, maxFileSizeBytes, language, size) => {
  await i18n.changeLanguage(language);

  expect(valuesOfTheLimits({ maxFileSizeBytes, maxPageCount: 30 })).toEqual({ size, count: 30 });
});

it('asks for the words without numbers while the limits are not known', () => {
  expect(valuesOfTheLimits(undefined)).toEqual({ context: 'no-limit' });
});

const POLISH_AND_ENGLISH = [
  { code: 'pl', name: 'Polish' },
  { code: 'en', name: 'English' },
];

it('opens the form with the first language when nothing was uploaded from the device', () => {
  expect(firstStudyLanguage(POLISH_AND_ENGLISH)).toBe('pl');
});

it('opens the form with the language of the last upload, and keeps only its code', () => {
  rememberTheStudyLanguage('en');

  expect(firstStudyLanguage(POLISH_AND_ENGLISH)).toBe('en');
  expect({ ...localStorage }).toEqual({ 'ilp.study-language': 'en' });
});

it('opens the form with the first language when the last one is no longer offered', () => {
  rememberTheStudyLanguage('lt');

  expect(firstStudyLanguage(POLISH_AND_ENGLISH)).toBe('pl');
});

it('chooses nothing where no language is offered', () => {
  expect(firstStudyLanguage([])).toBe('');
});

it('works also where the browser keeps nothing', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Nothing is kept here.');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Nothing is kept here.');
  });

  expect(() => rememberTheStudyLanguage('en')).not.toThrow();
  expect(firstStudyLanguage(POLISH_AND_ENGLISH)).toBe('pl');
});
