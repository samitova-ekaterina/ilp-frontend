import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CountryResponse, RegistrationRequest } from '../../../shared/models/api';
import {
  rememberTheAcceptedAction,
  useAcceptedAction,
} from '../../../shared/services/acceptedAction';
import { askWhoAmIAnew, ME_KEY } from '../../../shared/services/me';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { aTurnForTheMessages, anotherTab } from '../../../shared/testing/otherTab';
import { learner, ME_PATH, problem, server } from '../../../shared/testing/server';
import { ApiError, startAnotherSession } from '../../../shared/services/request';
import { COUNTRIES_KEY, isTheMonthStillOffered, useCountries, useRegister } from './registration';

const COUNTRIES: CountryResponse[] = [{ code: 'LT', consentAge: 14, name: 'Lithuania' }];

const FORM: RegistrationRequest = {
  email: 'anna@example.com',
  password: 'a password long enough',
  countryCode: 'LT',
  ageGroup: 'adult',
  role: 'learner',
  acceptedPolicyVersion: '1.1',
  statisticsConsent: false,
  interfaceLanguage: 'en',
  timeZone: 'Europe/Vilnius',
};

function renderWith<T>(hook: () => T) {
  const requests = newRequests();
  const rendered = renderHook(hook, {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  return { requests, ...rendered };
}

it('gives the countries under the name "countries", once, and the page shows its failure', async () => {
  server.use(http.get('/api/v1/countries', () => HttpResponse.json(COUNTRIES)));
  const { requests, result } = renderWith(() => useCountries());

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toEqual(COUNTRIES);
  expect(COUNTRIES_KEY).toEqual(['countries']);
  const query = requests.getQueryCache().find({ queryKey: COUNTRIES_KEY });
  expect(query?.meta).toEqual({ failureShownByThePage: true });
  expect(query?.isStale()).toBe(false);
});

it('sends the form as JSON and waits for the new answer "who am I"', async () => {
  const sent: { type: string | null; body: unknown }[] = [];
  server.use(
    http.post('/api/v1/users', async ({ request }) => {
      sent.push({ type: request.headers.get('Content-Type'), body: await request.json() });
      return new HttpResponse(null, { status: 201 });
    }),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { requests, result } = renderWith(() => useRegister());

  await result.current.mutateAsync(FORM);

  expect(sent).toEqual([{ type: 'application/json', body: FORM }]);
  expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  expect(requests.getMutationCache().getAll()[0].meta).toMatchObject({
    refusalShownByForm: true,
    nameOfTheForm: 'auth:createAccount.title',
  });
});

it('names the age of consent of the country sent in the words of a refusal', async () => {
  server.use(
    http.post('/api/v1/users', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { requests, result } = renderWith(() => useRegister());
  await result.current.mutateAsync(FORM);
  const { meta } = requests.getMutationCache().getAll()[0];
  requests.setQueryData(COUNTRIES_KEY, [
    { code: 'XX', name: 'Another', consentAge: 16 },
    { code: FORM.countryCode, name: 'Chosen', consentAge: 14 },
  ]);

  expect(meta?.valuesOfTheTexts?.(FORM, requests)).toEqual({ age: 14 });
  requests.setQueryData(COUNTRIES_KEY, [{ code: 'XX', name: 'Another', consentAge: 16 }]);
  expect(meta?.valuesOfTheTexts?.(FORM, requests)).toEqual({ age: undefined });
});

it('tells the other tabs of the browser that a new user has signed in', async () => {
  const tab = anotherTab();
  server.use(
    http.post('/api/v1/users', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { result } = renderWith(() => useRegister());

  await result.current.mutateAsync(FORM);

  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it('tells the other tabs nothing when the account is not created', async () => {
  const tab = anotherTab();
  server.use(
    http.post('/api/v1/users', () =>
      HttpResponse.json(problem(409, 'user.email-taken'), { status: 409 }),
    ),
  );
  const { result } = renderWith(() => useRegister());

  await result.current.mutateAsync(FORM).catch(() => undefined);
  await aTurnForTheMessages();

  expect(tab.heard).toEqual([]);
  tab.close();
});

it('takes the late answer to a registration after another tab has signed in, asks "who am I" anew and tells the other tabs', async () => {
  const tab = anotherTab();
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.post('/api/v1/users', async () => {
      asked = true;
      await untilLetGo;
      return new HttpResponse(null, { status: 201 });
    }),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { requests, result } = renderWith(() => useRegister());
  const registered = result.current.mutateAsync(FORM);
  await waitFor(() => expect(asked).toBe(true));

  startAnotherSession();
  letItGo();

  await expect(registered).resolves.toEqual(learner);
  expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it('remembers the new account while "who am I" has not named its user, and forgets it when it has', async () => {
  let whoAmI: () => Response = () =>
    HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
  server.use(
    http.post('/api/v1/users', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => whoAmI()),
  );
  const { requests, result } = renderWith(() => ({
    register: useRegister(),
    accepted: useAcceptedAction(),
  }));

  await act(() => result.current.register.mutateAsync(FORM));
  expect(result.current.accepted).toBe('registration');
  whoAmI = () => HttpResponse.json(learner);
  await act(() => askWhoAmIAnew(requests));

  expect(result.current.accepted).toBeNull();
});

it('forgets an earlier accepted account when the next registration starts', async () => {
  server.use(
    http.post('/api/v1/users', () =>
      HttpResponse.json(problem(409, 'user.email-taken'), { status: 409 }),
    ),
  );
  rememberTheAcceptedAction('registration');
  const { result } = renderWith(() => ({
    register: useRegister(),
    accepted: useAcceptedAction(),
  }));

  await act(() => result.current.register.mutateAsync(FORM).catch(() => undefined));

  expect(result.current.accepted).toBeNull();
});

it.each([
  ['an e-mail taken', { code: 'user.email-taken' }, true],
  ['the country', { errors: [{ field: 'countryCode', code: 'invalid' }] }, true],
  ['the terms, told on both screens', { errors: [{ field: 'acceptedPolicyVersion' }] }, false],
  [
    'the terms and the country',
    { errors: [{ field: 'acceptedPolicyVersion' }, { field: 'countryCode' }] },
    true,
  ],
  ['a pause, told on both screens', { code: 'auth.too-many-attempts' }, false],
])('knows of the refusal of %s whether the other screen may hide it', async (_, refused, may) => {
  server.use(
    http.post('/api/v1/users', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { requests, result } = renderWith(() => useRegister());
  await act(() => result.current.mutateAsync(FORM));

  const meta = requests.getMutationCache().getAll()[0]?.meta;
  const told = { ...problem(400, 'common.validation'), ...refused } as ReturnType<typeof problem>;
  expect(meta?.mayBeOnAnotherScreen?.(new ApiError(400, told))).toBe(may);
  expect(meta?.mayBeOnAnotherScreen?.(new ApiError(400, null))).toBe(false);
});

it('names no age in the words of a refusal while the countries are not known', async () => {
  server.use(
    http.post('/api/v1/users', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const { requests, result } = renderWith(() => useRegister());
  await act(() => result.current.mutateAsync(FORM));

  const meta = requests.getMutationCache().getAll()[0]?.meta;
  expect(meta?.valuesOfTheTexts?.(FORM, requests)).toEqual({ age: undefined });
});

describe('the month of birth right before the request goes', () => {
  // In December 2026 the months from December 2008 to December 2012 are of a user from 14 to 17.
  const MINOR = { ...FORM, ageGroup: '14-17', birthYear: 2008, birthMonth: 12 };
  const BEFORE = new Date('2026-12-31T23:59:00Z');
  const AFTER = new Date('2027-01-01T00:01:00Z');

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['offered in its last month', MINOR, COUNTRIES, BEFORE, true],
    ['not offered a month later', MINOR, COUNTRIES, AFTER, false],
    ['of another year', { ...MINOR, birthYear: 2007 }, COUNTRIES, BEFORE, false],
    ['of another month of the same year', { ...MINOR, birthMonth: 11 }, COUNTRIES, BEFORE, false],
    ['not named by an adult', FORM, COUNTRIES, AFTER, true],
    ['left to the server without the list of countries', MINOR, undefined, AFTER, true],
    ['left to the server for a country not in the list', MINOR, [], AFTER, true],
    [
      'offered by the age of consent of the country chosen',
      { ...MINOR, birthYear: 2012 },
      [{ code: 'XX', consentAge: 16, name: 'Another' }, ...COUNTRIES],
      BEFORE,
      true,
    ],
  ])('is %s', (_, form, countries, now, expected) => {
    vi.useFakeTimers({ now, toFake: ['Date'] });

    const offered = isTheMonthStillOffered(form, countries);

    expect(offered).toBe(expected);
  });

  it.each([
    ['the network', () => onlineManager.setOnline(true)],
    ['the token', () => undefined],
  ])(
    'is checked again after the wait for %s, and the form gets the refusal',
    async (wait, goOn) => {
      vi.useFakeTimers({ now: BEFORE, toFake: ['Date'] });
      const token = anAnswerHeldBack();
      let sent = 0;
      server.use(
        http.get('/api/v1/languages', async () => {
          await token.held();
          document.cookie = 'XSRF-TOKEN=a-token; Path=/';
          return HttpResponse.json([]);
        }),
        http.post('/api/v1/users', () => {
          sent += 1;
          return new HttpResponse(null, { status: 201 });
        }),
      );
      document.cookie =
        wait === 'the token' ? 'XSRF-TOKEN=; Max-Age=0; Path=/' : 'XSRF-TOKEN=a-token; Path=/';
      onlineManager.setOnline(wait === 'the token');
      const { requests, result } = renderWith(() => useRegister());
      requests.setQueryData(COUNTRIES_KEY, COUNTRIES);
      act(() => result.current.mutate(MINOR));
      if (wait === 'the token') {
        await waitFor(() => expect(token.asked()).toBe(1));
      } else {
        await waitFor(() => expect(result.current.isPaused).toBe(true));
      }

      vi.setSystemTime(AFTER);
      act(() => void goOn());
      token.letItGo();

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.error).toMatchObject({
        status: 400,
        problem: { errors: [{ field: 'birthMonth', code: 'out-of-range' }] },
      });
      expect(sent).toBe(0);
    },
  );

  it('is checked before the second try after a refused token too', async () => {
    vi.useFakeTimers({ now: BEFORE, toFake: ['Date'] });
    let sent = 0;
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    server.use(
      http.get('/api/v1/languages', () => {
        document.cookie = 'XSRF-TOKEN=a-new-token; Path=/';
        return HttpResponse.json([]);
      }),
      http.post('/api/v1/users', () => {
        sent += 1;
        vi.setSystemTime(AFTER);
        return HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 });
      }),
    );
    const { requests, result } = renderWith(() => useRegister());
    requests.setQueryData(COUNTRIES_KEY, COUNTRIES);

    act(() => result.current.mutate(MINOR));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ status: 400 });
    expect(sent).toBe(1);
  });
});
