import { onlineManager } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import type { LearningLinkResponse, MeResponse } from '../../../shared/models/api';
import { askOnce } from '../../../shared/services/actions';
import { arrivedAfterTheSignOut, useSigningOut } from '../../../shared/services/session';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  liza,
  ME_PATH,
  minorLearner,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../../../shared/testing/server';
import ProfilePage from './ProfilePage';

const CONSENT_PATH = '/api/v1/users/me/statistics-consent';

function linkWith(...names: string[]): LearningLinkResponse {
  return {
    id: `link-${names.join('-')}`,
    kind: 'with_teacher',
    groups: names.map((name) => ({ id: name, name })),
    startedAt: '2026-12-01T10:00:00Z',
    studyLanguage: 'en',
    teacherName: 'Anna Kowalska',
  };
}

function openTheProfile(user: MeResponse = liza) {
  server.use(signedInAs(user));
  const router = createMemoryRouter(
    [
      { path: '/profile', Component: ProfilePage },
      { path: '*', Component: () => <h1>Another page</h1> },
    ],
    { initialEntries: ['/profile'] },
  );
  render(withRequests(<RouterProvider router={router} />));
  return router;
}

function rowNames(): string[] {
  return [...document.querySelectorAll('main section > *, section > *')].map(
    (row) => row.firstElementChild?.textContent ?? row.textContent ?? '',
  );
}

it('shows an adult learner the rows of the frame Profile in three cards', async () => {
  server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.json([linkWith('B1 Evening')])));
  openTheProfile();

  expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await screen.findByText('1 group');
  const cards = document.querySelectorAll('section');

  expect(cards).toHaveLength(3);
  expect(rowNames()).toEqual([
    'Name',
    'E-mail',
    'Change password',
    'Language',
    'Time zone',
    'Statistics',
    'My groups',
    'I teach',
  ]);
  expect(screen.getByRole('link', { name: 'Name Liza' })).toHaveAttribute('href', '/profile/name');
  expect(screen.getByText('liza@example.com').closest('a')).toBeNull();
  expect(screen.getByRole('link', { name: 'Change password' })).toHaveAttribute(
    'href',
    '/profile/password',
  );
  expect(screen.getByRole('link', { name: 'Language English' })).toHaveAttribute(
    'href',
    '/profile/language',
  );
  expect(screen.getByRole('link', { name: 'Time zone Europe/Vilnius' })).toHaveAttribute(
    'href',
    '/profile/time-zone',
  );
  expect(screen.getByRole('switch', { name: 'Statistics' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  expect(screen.getByRole('link', { name: 'My groups 1 group' })).toHaveAttribute(
    'href',
    '/profile/groups',
  );
  expect(screen.getByRole('button', { name: 'I teach' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

it('counts the groups of all links with a teacher and leaves out the own learning', async () => {
  const own = { ...linkWith(), kind: 'self_directed', teacherName: null };
  server.use(
    http.get(LEARNING_LINKS_PATH, () =>
      HttpResponse.json([linkWith('B1 Evening', 'B1 Morning'), linkWith('A2'), own]),
    ),
  );
  openTheProfile();

  expect(await screen.findByRole('link', { name: 'My groups 3 groups' })).toBeVisible();
});

it('leads to the correction of the e-mail while it is not confirmed', async () => {
  openTheProfile({ ...liza, emailConfirmed: false });

  const email = await screen.findByRole('link', { name: 'E-mail liza@example.com' });

  expect(email).toHaveAttribute('href', '/profile/email');
});

it('says that no name is set when the user has entered none', async () => {
  openTheProfile({ ...liza, displayName: null });

  expect(await screen.findByRole('link', { name: 'Name Not set' })).toBeVisible();
});

it('shows the code of the language when the list of languages does not have it', async () => {
  openTheProfile({ ...liza, interfaceLanguage: 'lt' });

  expect(await screen.findByRole('link', { name: 'Language lt' })).toBeVisible();
});

it.each([
  ['a teacher', { ...teacher, interfaceLanguage: 'en' }, ['I teach', 'I learn'], 'I learn'],
  [
    'a user with both roles',
    { ...teacherAndLearner, interfaceLanguage: 'en' },
    ['My groups', 'I teach', 'I learn'],
    null,
  ],
  ['a learner of 14-17', minorLearner, ['My groups'], null],
])('shows %s the rows of the roles the user may have', async (_, user, rows, button) => {
  openTheProfile(user);

  await screen.findByRole('button', { name: 'Sign out' });
  const last = [...document.querySelectorAll('section')].at(-1)!;

  expect(
    [...last.children].map((row) => row.firstElementChild?.textContent ?? row.textContent),
  ).toEqual(rows);
  expect(screen.queryAllByRole('button', { name: /^I / }).map((row) => row.textContent)).toEqual(
    button === null ? [] : [button],
  );
});

it('marks a role the user has with a tick that a screen reader reads as On', async () => {
  openTheProfile({ ...teacherAndLearner, interfaceLanguage: 'en' });

  await screen.findByText('My groups');
  const teach = screen.getByText('I teach').parentElement!;

  expect(teach.tagName).toBe('DIV');
  expect(teach).toHaveTextContent('I teach On');
  expect(within(teach).getByText('On').className).toMatch(/visuallyHidden/);
});

it('gives the role of a teacher after the question, says so and shows it with a tick', async () => {
  const user = userEvent.setup();
  let roles = ['learner'];
  server.use(
    http.put('/api/v1/users/me/teaching', () => {
      roles = ['teacher', 'learner'];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheProfile();

  const teach = await screen.findByRole('button', { name: 'I teach' });
  server.use(http.get(ME_PATH, () => HttpResponse.json({ ...liza, roles })));
  await user.click(teach);
  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });
  expect(dialog).toHaveTextContent('You will get the Teaching role. It cannot be turned off.');
  await user.click(within(dialog).getByRole('button', { name: 'Start teaching' }));

  await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
  expect(await screen.findByText('I learn')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'I teach' })).not.toBeInTheDocument();
  expect(useToasts.getState().toasts).toMatchObject([{ kind: 'done', text: 'You can teach now.' }]);
});

it('gives the role of a learner to a teacher after the question', async () => {
  const user = userEvent.setup();
  server.use(http.put('/api/v1/users/me/learning', () => new HttpResponse(null, { status: 204 })));
  openTheProfile({ ...teacher, interfaceLanguage: 'en' });

  const learn = await screen.findByRole('button', { name: 'I learn' });
  server.use(signedInAs({ ...teacher, interfaceLanguage: 'en', roles: ['teacher', 'learner'] }));
  await user.click(learn);
  await user.click(screen.getByRole('button', { name: 'Start learning' }));

  expect(await screen.findByText('My groups')).toBeVisible();
  expect(useToasts.getState().toasts).toMatchObject([{ kind: 'done', text: 'You can learn now.' }]);
});

it('keeps the action closed with its word of waiting while the server answers, and Cancel still closes', async () => {
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  server.use(
    http.put('/api/v1/users/me/teaching', async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheProfile();

  await user.click(await screen.findByRole('button', { name: 'I teach' }));
  await user.click(screen.getByRole('button', { name: 'Start teaching' }));
  const waiting = await screen.findByRole('button', { name: 'Starting…' });
  expect(waiting).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
  answer.letItGo();
  await waitFor(() =>
    expect(useToasts.getState().toasts).toMatchObject([{ text: 'You can teach now.' }]),
  );
});

it('closes the question on Cancel without asking the server', async () => {
  const user = userEvent.setup();
  openTheProfile();

  await user.click(await screen.findByRole('button', { name: 'I teach' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
});

it('turns the statistics on at once, waits for the server and keeps the saved choice', async () => {
  const user = userEvent.setup();
  let sent: unknown = null;
  const answer = anAnswerHeldBack();
  server.use(
    http.put(CONSENT_PATH, async ({ request }) => {
      sent = await request.json();
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheProfile();

  const row = await screen.findByRole('switch', { name: 'Statistics' });
  server.use(signedInAs({ ...liza, statisticsConsent: true }));
  await user.click(row);

  expect(row).toHaveAttribute('aria-checked', 'true');
  expect(row).toHaveAttribute('aria-disabled', 'true');
  answer.letItGo();
  await waitFor(() => expect(row).not.toHaveAttribute('aria-disabled'));
  expect(row).toHaveAttribute('aria-checked', 'true');
  expect(sent).toEqual({ given: true });
});

it('turns the statistics back when the server refuses the choice', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(http.put(CONSENT_PATH, () => new HttpResponse(null, { status: 500 })));
  openTheProfile({ ...liza, statisticsConsent: true });

  const row = await screen.findByRole('switch', { name: 'Statistics' });
  await user.click(row);

  await waitFor(() => expect(row).not.toHaveAttribute('aria-disabled'));
  expect(row).toHaveAttribute('aria-checked', 'true');
});

it('signs the user out and leaves the way to the sign-in page to the frame', async () => {
  const user = userEvent.setup();
  let closed = false;
  server.use(
    http.delete('/api/v1/sessions/current', () => {
      closed = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheProfile();
  const { result } = renderHook(() => useSigningOut());

  await user.click(await screen.findByRole('button', { name: 'Sign out' }));

  await waitFor(() => expect(result.current).toBe(true));
  expect(closed).toBe(true);
  act(() => arrivedAfterTheSignOut());
});

it('shows the choice of the statistics on its way, sent from elsewhere, and keeps the switch closed until it is answered', async () => {
  openTheProfile();
  const row = await screen.findByRole('switch', { name: 'Statistics' });

  act(() => {
    askOnce('statistics-consent', true);
  });

  expect(row).toHaveAttribute('aria-checked', 'true');
  expect(row).toHaveAttribute('aria-disabled', 'true');
});

it.each([
  ['the switch of the statistics', CONSENT_PATH, 'put'],
  ['Sign out', '/api/v1/sessions/current', 'delete'],
] as const)('sends one request for two presses of %s', async (name, path, method) => {
  const answer = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http[method](path, async () => {
      sent += 1;
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheProfile();
  const control =
    name === 'Sign out'
      ? await screen.findByRole('button', { name: 'Sign out' })
      : await screen.findByRole('switch', { name: 'Statistics' });

  act(() => {
    fireEvent.click(control);
    fireEvent.click(control);
  });

  await waitFor(() => expect(sent).toBe(1));
  answer.letItGo();
  await waitFor(() => expect(answer.asked()).toBe(1));
  expect(sent).toBe(1);
});

it('sends one role for two presses of the action of the question', async () => {
  const answer = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http.put('/api/v1/users/me/teaching', async () => {
      sent += 1;
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  openTheProfile();
  await user.click(await screen.findByRole('button', { name: 'I teach' }));
  const start = screen.getByRole('button', { name: 'Start teaching' });

  act(() => {
    fireEvent.click(start);
    fireEvent.click(start);
  });

  await waitFor(() => expect(sent).toBe(1));
  expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled();
  answer.letItGo();
  expect(sent).toBe(1);
});

it.each(['Cancel', 'Escape'])(
  'does not ask for a role when its question is closed with %s before the network is back',
  async (how) => {
    const user = userEvent.setup();
    openTheProfile();
    await user.click(await screen.findByRole('button', { name: 'I teach' }));
    onlineManager.setOnline(false);
    await user.click(screen.getByRole('button', { name: 'Start teaching' }));
    const waiting = screen.getByRole('button', { name: 'Starting…' });

    if (how === 'Cancel') {
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
    } else {
      fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    }
    onlineManager.setOnline(true);

    // No answer is prepared for the role: a request would fail the test.
    await user.click(screen.getByRole('button', { name: 'I teach' }));
    expect(waiting).toHaveTextContent('Start teaching');
    expect(waiting).toBeEnabled();
  },
);

it('closes the question about a role the user has got meanwhile', async () => {
  const user = userEvent.setup();
  server.use(signedInAs(liza));
  const requests = newRequests();
  const router = createMemoryRouter([{ path: '/profile', Component: ProfilePage }], {
    initialEntries: ['/profile'],
  });
  render(withRequests(<RouterProvider router={router} />, requests));
  await user.click(await screen.findByRole('button', { name: 'I teach' }));
  const dialog = screen.getByRole('dialog');
  const asked = dialog.hasAttribute('open');

  act(() => requests.setQueryData(['me'], { ...liza, roles: ['learner', 'teacher'] }));

  expect(asked).toBe(true);
  await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
});
