import { act, render, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { describe, expect, it, vi } from 'vitest';
import type { CountryResponse, PolicyVersionResponse, Problem } from '../../../shared/models/api';
import { enter } from '../../../shared/testing/enter';
import { aTurnForTheMessages } from '../../../shared/testing/otherTab';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { rememberTheAcceptedAction } from '../../../shared/services/acceptedAction';
import { askOnce } from '../../../shared/services/actions';
import { hearOfEveryLeaving } from '../../../shared/services/owner';
import { learner, ME_PATH, problem, server } from '../../../shared/testing/server';
import { setInSight, watched } from '../../../shared/testing/sight';
import CreateAccountPage from './CreateAccountPage';

const COUNTRIES: CountryResponse[] = [
  { code: 'LT', consentAge: 14, name: 'Lithuania' },
  { code: 'PL', consentAge: 16, name: 'Poland' },
];
const POLICY: PolicyVersionResponse = {
  versionNumber: '1.1',
  effectiveFrom: '2026-12-10',
  policyText: 'Your account.\n\nStatistics.',
};
const PASSWORD = 'a password long enough';

type Answer = () => Response;

function prepare(answer?: Answer, policies: PolicyVersionResponse[] = [POLICY]) {
  const sent: Record<string, unknown>[] = [];
  let asksWhoAmI = 0;
  // The answer to the registration may be held until the test lets it go, to see the screen while it is on its way.
  let held: Promise<void> | null = null;
  let letItGo = () => {};
  let policyAsked = 0;
  server.use(
    http.get('/api/v1/countries', () => HttpResponse.json(COUNTRIES)),
    http.get('/api/v1/policy-versions/current', () => {
      const policy = policies[Math.min(policyAsked, policies.length - 1)];
      policyAsked += 1;
      return HttpResponse.json(policy);
    }),
    http.post('/api/v1/users', async ({ request }) => {
      sent.push((await request.json()) as Record<string, unknown>);
      if (held) {
        await held;
      }
      return answer?.() ?? new HttpResponse(null, { status: 201 });
    }),
    http.get(ME_PATH, () => {
      asksWhoAmI += 1;
      return HttpResponse.json(learner);
    }),
  );
  return {
    sent,
    whoAmI: () => asksWhoAmI,
    policyAsked: () => policyAsked,
    holdTheAnswer: () => {
      held = new Promise<void>((resolve) => {
        letItGo = resolve;
      });
    },
    letTheAnswerGo: () => letItGo(),
  };
}

function held() {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  return { free, letGo: () => letGo() };
}

function open(path = '/create-account', beforeTheSignIn?: () => Promise<unknown>) {
  const router = createMemoryRouter(
    [
      { path: '/create-account', Component: CreateAccountPage },
      {
        path: '/sign-in',
        loader: async () => {
          await beforeTheSignIn?.();
          return null;
        },
        Component: () => <h1>Sign in page</h1>,
      },
    ],
    { initialEntries: [path] },
  );
  const requests = newRequests();
  render(withRequests(<RouterProvider router={router} />, requests));
  return { router, requests, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

async function fillTheFirstScreen(user: User, country = 'LT') {
  await user.type(await screen.findByLabelText('E-mail'), 'anna@example.com');
  await user.type(screen.getByLabelText('Password'), PASSWORD);
  await user.selectOptions(screen.getByLabelText('Country'), country);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByLabelText('Age');
}

// The place of the main button is watched too, but it stands outside the box of the terms.
const endOfTheTerms = () =>
  watched()
    .filter((element) => element.closest('[role="region"]'))
    .at(-1);

async function readTheTerms() {
  await screen.findByRole('region', { name: 'Terms and policy' });
  act(() => setInSight(endOfTheTerms()!, true));
}

async function asAnAdult(user: User, role = 'teacher') {
  await user.selectOptions(screen.getByLabelText('Age'), 'adult');
  await user.selectOptions(screen.getByLabelText('Role'), role);
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));
}

function refused(status: number, body: Problem, headers?: Record<string, string>): Answer {
  return () => HttpResponse.json(body, { status, headers });
}

function badRequest(...pairs: [string, string][]): Answer {
  return refused(400, {
    ...problem(400, 'common.bad-request'),
    errors: pairs.map(([field, code]) => ({ field, code })),
  });
}

it('shows the first screen of the frame RegisterPhone, ready for the manager of passwords', async () => {
  prepare();
  open();

  expect(await screen.findByRole('heading', { level: 1, name: 'Create account' })).toBeVisible();
  expect(screen.getByText('1/2')).toBeInTheDocument();
  expect(await screen.findByLabelText('E-mail')).toHaveAttribute('autocomplete', 'username');
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password');
  const country = screen.getByLabelText('Country');
  expect(country).toHaveDisplayValue('Not chosen');
  expect(screen.getByRole('option', { name: 'Poland' })).toBeInTheDocument();
});

it('does not go on while a field of the first screen is empty, and says why under each', async () => {
  prepare();
  const { router, user } = open();

  await user.click(await screen.findByRole('button', { name: 'Next' }));

  expect(await screen.findByText('Enter an e-mail address')).toBeInTheDocument();
  expect(screen.getByText('At least 15 characters')).toBeInTheDocument();
  expect(screen.getByText('Choose a country')).toBeInTheDocument();
  expect(screen.getByLabelText('E-mail')).toHaveFocus();
  expect(router.state.location.search).toBe('');
});

it('takes away the error of each field of the first screen as soon as the field is corrected', async () => {
  prepare();
  const { router, user } = open();
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText('Enter an e-mail address');

  await user.type(screen.getByLabelText('E-mail'), 'anna@example.com');
  await waitFor(() =>
    expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid', 'true'),
  );
  expect(screen.queryByText('Enter an e-mail address')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');

  await user.type(screen.getByLabelText('Password'), PASSWORD);
  await waitFor(() =>
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid', 'true'),
  );
  expect(screen.getByLabelText('Country')).toHaveAttribute('aria-invalid', 'true');

  await user.selectOptions(screen.getByLabelText('Country'), 'LT');
  await waitFor(() =>
    expect(screen.getByLabelText('Country')).not.toHaveAttribute('aria-invalid', 'true'),
  );
  expect(screen.queryByText('Choose a country')).not.toBeInTheDocument();
  expect(router.state.location.search).toBe('');
});

it('does not mark a field before the first Next, while the user is still typing', async () => {
  prepare();
  const { user } = open();

  await user.type(await screen.findByLabelText('E-mail'), 'anna');

  expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByText(/e-mail address/i)).not.toBeInTheDocument();
});

it('goes to the second screen with Next and back with Back, keeping what was filled in', async () => {
  prepare();
  const { router, user } = open('/create-account?from=%2Ftoday');

  await fillTheFirstScreen(user);
  expect(router.state.location.search).toBe('?from=%2Ftoday&step=2');
  expect(screen.getByText('2/2')).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Back' }));

  expect(await screen.findByLabelText('E-mail')).toHaveValue('anna@example.com');
  expect(screen.getByLabelText('Country')).toHaveValue('LT');
  expect(router.state.location.search).toBe('?from=%2Ftoday');
});

it('opens the first screen when the second is opened before it', async () => {
  prepare();
  const { router } = open('/create-account?step=2');

  expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
  expect(router.state.location.search).toBe('');
  expect(router.state.historyAction).toBe('REPLACE');
});

it('does not bring a guest back who has chosen another page before the countries have come', async () => {
  prepare();
  const theCountries = held();
  const theNextPage = held();
  server.use(
    http.get('/api/v1/countries', async () => {
      await theCountries.free;
      return HttpResponse.json(COUNTRIES);
    }),
  );
  const { router, requests } = open('/create-account?step=2', () => theNextPage.free);
  const forget = hearOfEveryLeaving(router);
  await screen.findByRole('heading', { name: /Create account/ });

  act(() => void router.navigate('/sign-in'));
  theCountries.letGo();
  await waitFor(() => expect(requests.isFetching()).toBe(0));
  expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
  await act(async () => {
    theNextPage.letGo();
    await theNextPage.free;
  });

  expect(await screen.findByRole('heading', { name: 'Sign in page' })).toBeVisible();
  forget();
});

it('opens the first screen when the way to another page is given up', async () => {
  prepare();
  const { router, requests } = open('/create-account?step=2', () => new Promise(() => {}));
  const forget = hearOfEveryLeaving(router);
  act(() => void router.navigate('/sign-in'));
  await waitFor(() => expect(requests.getQueryCache().getAll()).not.toHaveLength(0));
  await waitFor(() => expect(requests.isFetching()).toBe(0));
  expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
  await act(() => router.navigate('/create-account?step=2', { replace: true }));

  expect(await screen.findByLabelText('E-mail')).toBeVisible();
  expect(router.state.location.search).toBe('');
  forget();
});

it('names the ages by the age of consent of the chosen country', async () => {
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user, 'PL');

  const ages = screen.getAllByRole('option').map((option) => option.textContent);

  expect(ages).toEqual(['Not chosen', 'Under 16', '16-17', '18 or older']);
});

it('tells at once that a user under the age of consent cannot create an account', async () => {
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);

  await user.selectOptions(screen.getByLabelText('Age'), 'below-consent-age');

  expect(
    await screen.findByText('In your country, you can create an account from the age of 14.'),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText('Role')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Birth month and year')).not.toBeInTheDocument();
});

it('asks the role only of an adult and the month of birth only of the group up to 17', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 12)));
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);

  await user.selectOptions(screen.getByLabelText('Age'), 'adult');
  expect(screen.getByLabelText('Role')).toHaveDisplayValue('Not chosen');
  expect(screen.queryByLabelText('Birth month and year')).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');

  expect(screen.queryByLabelText('Role')).not.toBeInTheDocument();
  const months = screen.getByLabelText('Birth month and year');
  const names = [...(months as HTMLSelectElement).options].map((option) => option.textContent);
  expect(names[0]).toBe('Not chosen');
  expect(names[1]).toBe('December 2008');
  expect(names.at(-1)).toBe('December 2012');
  expect(names).toHaveLength(50);
});

it('says what is missing on the second screen', async () => {
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));

  await user.click(screen.getByRole('button', { name: 'Create account' }));
  expect(await screen.findByText('Choose your age')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Age'), 'adult');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  expect(await screen.findByText('Choose a role')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText('Choose the month and year of birth')).toBeInTheDocument();
});

it('opens the checkboxes when the terms are read and the button when the user agrees', async () => {
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  const agree = screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' });
  const create = screen.getByRole('button', { name: 'Create account' });

  expect(agree).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: 'Statistics' })).toBeDisabled();
  expect(create).toBeDisabled();
  await readTheTerms();
  await user.click(agree);

  expect(screen.getByRole('checkbox', { name: 'Statistics' })).toBeEnabled();
  expect(create).toBeEnabled();
});

it('sends an adult with the role, the version of the terms, the language and the time zone, then asks "who am I"', async () => {
  const server = prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  await user.click(screen.getByRole('checkbox', { name: 'Statistics' }));

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  await waitFor(() => expect(server.whoAmI()).toBe(1));
  expect(server.sent).toEqual([
    {
      email: 'anna@example.com',
      password: PASSWORD,
      countryCode: 'LT',
      ageGroup: 'adult',
      role: 'teacher',
      acceptedPolicyVersion: '1.1',
      statisticsConsent: true,
      interfaceLanguage: 'en',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  ]);
});

it('says that the account is being created and keeps the button and every choice closed until the answer', async () => {
  const server = prepare();
  server.holdTheAnswer();
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  await user.click(screen.getByRole('checkbox', { name: 'Statistics' }));

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('button', { name: 'Creating…' })).toBeDisabled();
  expect(screen.getByLabelText('Age')).toBeDisabled();
  expect(screen.getByLabelText('Role')).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' })).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: 'Statistics' })).toBeDisabled();
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByLabelText('E-mail')).toBeDisabled();
  expect(screen.getByLabelText('Password')).toBeDisabled();
  expect(screen.getByLabelText('Country')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  server.letTheAnswerGo();
  await waitFor(() => expect(server.whoAmI()).toBe(1));
  expect(server.sent).toMatchObject([{ role: 'teacher', statisticsConsent: true }]);
});

it('keeps the choices open before the form is sent', async () => {
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  expect(screen.getByLabelText('Age')).toBeEnabled();
  expect(screen.getByLabelText('Role')).toBeEnabled();
  expect(screen.getByRole('checkbox', { name: 'Statistics' })).toBeEnabled();
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(await screen.findByLabelText('E-mail')).toBeEnabled();
  expect(screen.getByLabelText('Country')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
});

it('does not create the account when the user leaves the page while it waits for the network', async () => {
  const server = prepare();
  const { user, router } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  act(() => onlineManager.setOnline(false));

  try {
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('button', { name: 'Creating…' })).toBeDisabled();
    expect(screen.getByLabelText('Role')).toBeDisabled();
    await act(() => router.navigate('/sign-in'));
    await screen.findByRole('heading', { name: 'Sign in page' });
  } finally {
    act(() => onlineManager.setOnline(true));
  }
  await aTurnForTheMessages();

  expect(server.sent).toEqual([]);
});

it('sends a user up to 17 as a learner with the year and the month of birth', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 12)));
  const server = prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');
  await user.selectOptions(screen.getByLabelText('Birth month and year'), 'March 2011');
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  await waitFor(() => expect(server.sent).toHaveLength(1));
  expect(server.sent[0]).toMatchObject({
    ageGroup: '14-17',
    role: 'learner',
    birthYear: 2011,
    birthMonth: 3,
    statisticsConsent: false,
  });
});

it('clears a month of birth when another country is chosen', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 12)));
  prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');
  await user.selectOptions(screen.getByLabelText('Birth month and year'), 'March 2012');
  await user.click(screen.getByRole('link', { name: 'Back' }));

  await user.selectOptions(await screen.findByLabelText('Country'), 'PL');
  await user.click(screen.getByRole('button', { name: 'Next' }));

  expect(await screen.findByLabelText('Birth month and year')).toHaveDisplayValue('Not chosen');
});

it('brings the user back to the e-mail when an account has it, with the ways to sign in', async () => {
  prepare(refused(409, problem(409, 'user.email-taken')));
  const { router, user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(
    await screen.findByText('An account with this e-mail already exists.'),
  ).toBeInTheDocument();
  expect(router.state.location.search).toBe('');
  await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveFocus());
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
});

it('brings the user back to the first refused field of the first screen', async () => {
  prepare(badRequest(['password', 'compromised'], ['countryCode', 'unknown']));
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText('Found among leaked passwords')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());
});

it('tells the refusals of the second screen under their fields, the year of birth under the month', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 12)));
  prepare(badRequest(['birthYear', 'out-of-range']));
  const { router, user } = open();
  await fillTheFirstScreen(user);
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');
  await user.selectOptions(screen.getByLabelText('Birth month and year'), 'March 2011');
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(
    await screen.findByText(
      'This month does not fit the age you chose. Choose another month or another age.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Birth month and year')).toHaveFocus();
  expect(router.state.location.search).toBe('?step=2');
});

it('tells a teacher under 18 under the role', async () => {
  prepare(badRequest(['role', 'teacher-under-18']));
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText('Teaching is available from the age of 18.')).toBeInTheDocument();
});

it('loads the terms again when they have changed, and asks to read and agree once more', async () => {
  const newer = { ...POLICY, versionNumber: '1.2' };
  const server = prepare(badRequest(['acceptedPolicyVersion', 'outdated']), [POLICY, newer]);
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(
    await screen.findByText('The terms have changed. Read them again and agree.'),
  ).toBeInTheDocument();
  expect(await screen.findByText('Version 1.2')).toBeInTheDocument();
  expect(server.policyAsked()).toBe(2);
  const agree = screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' });
  expect(agree).not.toBeChecked();
  expect(agree).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
  await readTheTerms();
  await user.click(agree);

  expect(
    screen.queryByText('The terms have changed. Read them again and agree.'),
  ).not.toBeInTheDocument();
});

it('reads the terms anew also when the server gives the same version again', async () => {
  prepare(badRequest(['acceptedPolicyVersion', 'outdated']));
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  const oldEnd = endOfTheTerms();

  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByText('The terms have changed. Read them again and agree.');
  const agree = screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' });
  expect(agree).toBeDisabled();
  // The old text has gone: the end of the text that has come again is watched anew.
  await waitFor(() => expect(endOfTheTerms()).not.toBe(oldEnd));
  await readTheTerms();

  expect(agree).toBeEnabled();
});

it('tells a pause under the form and keeps the button closed until it ends', async () => {
  prepare(refused(429, problem(429, 'auth.too-many-attempts'), { 'Retry-After': '30' }));
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts.');
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
});

it('says the page did not open when the countries do not come, and loads them again', async () => {
  prepare();
  server.use(http.get('/api/v1/countries', () => HttpResponse.error(), { once: true }));
  const { user } = open();

  await user.click(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByLabelText('Country')).toBeInTheDocument();
});

it('speaks Russian with the forms of the words of the frames', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 12)));
  await i18n.changeLanguage('ru');
  prepare();
  const { user } = open();

  expect(await screen.findByLabelText('Страна')).toHaveDisplayValue('Не выбрана');
  await user.type(screen.getByLabelText('Почта'), 'anna@example.com');
  await user.type(screen.getByLabelText('Пароль'), PASSWORD);
  await user.selectOptions(screen.getByLabelText('Страна'), 'LT');
  await user.click(screen.getByRole('button', { name: 'Далее' }));
  expect(await screen.findByLabelText('Возраст')).toHaveDisplayValue('Не выбран');
  await user.selectOptions(screen.getByLabelText('Возраст'), '14-17');

  expect(screen.getByLabelText('Месяц и год рождения')).toHaveDisplayValue('Не выбраны');
  expect(screen.getByRole('option', { name: 'Март 2011' })).toBeInTheDocument();
});

it('tells that the account is created but the session is not kept, and lets the form not be sent again', async () => {
  const sent = prepare();
  server.use(
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    ),
  );
  const { user } = open('/create-account?from=%2Fprofile%2Fname');
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(
    await screen.findByText(
      'Your account has been created, but the browser did not keep the session. Allow cookies for this site and sign in.',
    ),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create account');
  expect(sent.sent).toHaveLength(1);
});

it('takes no agreement with the old text while the new terms are on their way, and sends the version read', async () => {
  let refused = true;
  prepare(() =>
    refused
      ? badRequest(['acceptedPolicyVersion', 'outdated'])()
      : new HttpResponse(null, { status: 201 }),
  );
  let letTheNewTermsGo = () => {};
  const untilTheNewTerms = new Promise<void>((resolve) => {
    letTheNewTermsGo = resolve;
  });
  let policyAsked = 0;
  server.use(
    http.get('/api/v1/policy-versions/current', async () => {
      policyAsked += 1;
      if (policyAsked === 1) {
        return HttpResponse.json(POLICY);
      }
      await untilTheNewTerms;
      return HttpResponse.json({ ...POLICY, versionNumber: '1.2', policyText: 'New terms.' });
    }),
  );
  const sent: Record<string, unknown>[] = [];
  server.use(
    http.post('/api/v1/users', async ({ request }) => {
      sent.push((await request.json()) as Record<string, unknown>);
      return refused
        ? badRequest(['acceptedPolicyVersion', 'outdated'])()
        : new HttpResponse(null, { status: 201 });
    }),
  );
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByText('The terms have changed. Read them again and agree.');
  refused = false;

  expect(screen.queryByRole('region', { name: 'Terms and policy' })).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();

  letTheNewTermsGo();
  expect(await screen.findByText('Version 1.2')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' })).toBeDisabled();
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent.map((form) => form.acceptedPolicyVersion)).toEqual(['1.1', '1.2']);
});

it('lets the new terms be asked again when they do not come after the refusal', async () => {
  prepare(badRequest(['acceptedPolicyVersion', 'outdated']));
  let failing = false;
  server.use(
    http.get('/api/v1/policy-versions/current', () =>
      failing ? HttpResponse.error() : HttpResponse.json(POLICY),
    ),
  );
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  failing = true;

  await user.click(screen.getByRole('button', { name: 'Create account' }));
  const tryAgain = await screen.findByRole('button', { name: 'Try again' });
  failing = false;
  await user.click(tryAgain);

  expect(await screen.findByRole('region', { name: 'Terms and policy' })).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' })).toBeDisabled();
});

it('takes the user back to a field of the first screen changed after Next, as by Back and Forward of the browser', async () => {
  const { sent } = prepare();
  const { router, user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  await act(() => router.navigate(-1));
  await user.clear(await screen.findByLabelText('E-mail'));
  await act(() => router.navigate(1));

  await user.click(await screen.findByRole('button', { name: 'Create account' }));

  const email = await screen.findByLabelText('E-mail');
  await waitFor(() => expect(email).toHaveFocus());
  expect(email).toHaveAccessibleDescription(/./);
  expect(sent).toEqual([]);
});

it('keeps the address to return to on the links under a taken e-mail', async () => {
  prepare(() => HttpResponse.json(problem(409, 'user.email-taken'), { status: 409 }));
  const { user } = open('/create-account?from=%2Fprofile%2Fname');
  await fillTheFirstScreen(user);
  await asAnAdult(user);

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in?from=%2Fprofile%2Fname',
  );
  expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password?from=%2Fprofile%2Fname',
  );
});

it('still tells that the account is created when the page opens anew after a failure of "who am I"', async () => {
  prepare();
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  rememberTheAcceptedAction('registration');

  render(
    withRequests(
      <RouterProvider
        router={createMemoryRouter([{ path: '/create-account', Component: CreateAccountPage }], {
          initialEntries: ['/create-account?step=2'],
        })}
      />,
      requests,
    ),
  );

  expect(
    await screen.findByText(
      'Your account has been created, but the browser did not keep the session. Allow cookies for this site and sign in.',
    ),
  ).toBeVisible();
  expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
});

it('opens the form when the remembered result is of a sign-in, not of a new account', async () => {
  prepare();
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  rememberTheAcceptedAction('sign-in');

  render(
    withRequests(
      <RouterProvider
        router={createMemoryRouter([{ path: '/create-account', Component: CreateAccountPage }], {
          initialEntries: ['/create-account'],
        })}
      />,
      requests,
    ),
  );

  expect(await screen.findByLabelText('E-mail')).toBeVisible();
});

it('puts the focus on the refused e-mail at once when the answer comes on the first screen, and the next refusal too', async () => {
  const { holdTheAnswer, letTheAnswerGo, sent } = prepare(
    refused(409, problem(409, 'user.email-taken')),
  );
  const { router, user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  holdTheAnswer();
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(() => router.navigate(-1));
  await screen.findByLabelText('E-mail');

  letTheAnswerGo();

  expect(await screen.findByText('An account with this e-mail already exists.')).toBeVisible();
  await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveFocus());
  await user.clear(screen.getByLabelText('E-mail'));
  await user.type(screen.getByLabelText('E-mail'), 'anna.other@example.com');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByLabelText('Age');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(sent).toHaveLength(2));
  await waitFor(() => expect(router.state.location.search).toBe(''));
  await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveFocus());
});

it.each([
  ['no @', 'anna.example.org', 'Enter an e-mail address'],
  ['too many characters', `${'a'.repeat(250)}@example.org`, 'At most 254 characters'],
])('stops an address with %s on the first screen', async (_, address, why) => {
  prepare();
  const { router, user } = open();
  await enter(user, await screen.findByLabelText('E-mail'), address);
  await user.type(screen.getByLabelText('Password'), PASSWORD);
  await user.selectOptions(screen.getByLabelText('Country'), 'LT');

  await user.click(screen.getByRole('button', { name: 'Next' }));

  expect(await screen.findByText(why)).toBeVisible();
  expect(router.state.location.search).toBe('');
});

it('keeps the page opened again closed while an account asked for before is on its way', async () => {
  const prepared = prepare();
  askOnce('registration');
  open();

  expect(await screen.findByLabelText('E-mail')).toBeDisabled();
  expect(screen.getByLabelText('Password')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(prepared.sent).toEqual([]);
});

it('does not send a month of birth that has gone from the list over the end of the month', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 23, 59)));
  const server = prepare();
  const { user } = open();
  await fillTheFirstScreen(user);
  await user.selectOptions(screen.getByLabelText('Age'), '14-17');
  await user.selectOptions(screen.getByLabelText('Birth month and year'), 'December 2008');
  await readTheTerms();
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' }));
  vi.setSystemTime(new Date(Date.UTC(2027, 0, 1, 0, 1)));

  await user.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText(/^This month does not fit the age you chose/)).toBeVisible();
  expect(screen.getByLabelText('Birth month and year')).toHaveFocus();
  expect(server.sent).toEqual([]);
  expect(askOnce('registration')).toBe(true);
});

it.each([
  [
    'a pause',
    refused(429, problem(429, 'auth.too-many-attempts'), { 'Retry-After': '60' }),
    /^Too many attempts/,
  ],
  [
    'changed terms',
    badRequest(['acceptedPolicyVersion', 'outdated']),
    'The terms have changed. Read them again and agree.',
  ],
])('tells on the first screen why no account was created: %s', async (_, answer, text) => {
  const server = prepare(answer);
  const { user } = open();
  await fillTheFirstScreen(user);
  await asAnAdult(user);
  server.holdTheAnswer();
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(server.sent).toHaveLength(1));
  await user.click(screen.getByRole('link', { name: 'Back' }));
  await screen.findByLabelText('Country');

  server.letTheAnswerGo();

  expect(await screen.findByText(text)).toBeVisible();
  expect(screen.getByLabelText('Country')).toBeEnabled();
});

it('says nothing of a session not kept while "who am I" is still read after the registration', async () => {
  prepare();
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  rememberTheAcceptedAction('registration');
  askOnce('registration');
  const router = createMemoryRouter([{ path: '/', Component: CreateAccountPage }]);

  render(withRequests(<RouterProvider router={router} />, requests));

  expect(await screen.findByLabelText('E-mail')).toBeVisible();
  expect(screen.queryByText(/did not keep the session/)).not.toBeInTheDocument();
});

describe('another country after what was said of the age', () => {
  it('says the age of the new country when the chosen age is too young for it as well', async () => {
    prepare();
    const { user } = open();
    await fillTheFirstScreen(user, 'LT');
    await user.selectOptions(screen.getByLabelText('Age'), 'below-consent-age');
    expect(await screen.findByText(/from the age of 14\.$/)).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Back' }));

    await user.selectOptions(await screen.findByLabelText('Country'), 'PL');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText(/from the age of 16\.$/)).toBeVisible();
  });

  it('takes away what the server has said of the last one, on both screens', async () => {
    prepare(badRequest(['ageGroup', 'below-consent-age']));
    const { user } = open();
    await fillTheFirstScreen(user, 'LT');
    await asAnAdult(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/from the age of 14\.$/)).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Back' }));
    expect(await screen.findByText(/^Age: /)).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Country'), 'PL');

    expect(screen.queryByText(/^Age: /)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByLabelText('Age');
    expect(screen.queryByText(/from the age of/)).not.toBeInTheDocument();
  });

  it('takes away the refusal of the role when another age is chosen', async () => {
    prepare(badRequest(['role', 'unknown']));
    const { user } = open();
    await fillTheFirstScreen(user, 'LT');
    await asAnAdult(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Check this field')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Age'), '14-17');
    await user.selectOptions(screen.getByLabelText('Age'), 'adult');

    expect(screen.queryByText('Check this field')).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Back' }));
    await screen.findByLabelText('Country');
    expect(screen.queryByText(/^Role: /)).not.toBeInTheDocument();
  });

  it('does not tell on the first screen of an age chosen after the refused one', async () => {
    prepare(badRequest(['ageGroup', 'below-consent-age']));
    const { user } = open();
    await fillTheFirstScreen(user, 'LT');
    await asAnAdult(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/from the age of 14\.$/)).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Age'), 'below-consent-age');
    expect(await screen.findByText(/from the age of 14\.$/)).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Back' }));
    await screen.findByLabelText('Country');

    expect(screen.queryByText(/^Age: /)).not.toBeInTheDocument();
  });
});
