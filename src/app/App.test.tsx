import { QueryObserver } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import type { MeResponse } from '../shared/models/api';
import { useCurrentRole } from '../shared/services/currentRole';
import { request } from '../shared/services/request';
import { useToasts } from '../shared/services/toasts';
import { anAnswerHeldBack } from '../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../shared/testing/log';
import {
  LANGUAGES_PATH,
  learner,
  MATERIALS_PATH,
  ME_PATH,
  nobodySignedIn,
  PLACES_PATH,
  problem,
  REPORT_PATH,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../shared/testing/server';
import { App } from './App';
import { queryClient } from './queryClient';
import { router } from './router';

const GUEST = null;

async function openAppAt(path: string, user: MeResponse | null = teacherAndLearner) {
  server.use(user === GUEST ? nobodySignedIn : signedInAs(user));
  await router.navigate(path);
  render(<App />);
}

function address(): string {
  return `${router.state.location.pathname}${router.state.location.search}`;
}

// The page goes first: a page still on the screen asks who has signed in again once its answer is cleared.
afterEach(() => {
  cleanup();
  queryClient.clear();
});

it.each([
  ['/lessons', 'Lessons'],
  ['/lessons/5', 'Lesson summary'],
  ['/students', 'Students'],
  ['/students/7', 'Student card'],
  ['/students/7/proposals/3', 'Adaptation proposal with rationale'],
  ['/students/7/homework/new', 'Homework assignment'],
  ['/library', 'Library'],
  ['/library/upload', 'Upload material'],
  ['/library/materials/2/split', 'Document split'],
  ['/library/materials/2/report', 'Clothes worksheet'],
  ['/library/materials/2/flagged', 'Flagged places'],
  ['/library/exercises/9/presentation', 'Exercise presentation'],
  ['/today', 'Today'],
  ['/today/tasks/4', 'Task and answer result'],
  ['/level', 'Level'],
  ['/profile', 'Profile'],
  ['/profile/name', 'Name'],
  ['/profile/password', 'Change password'],
  ['/profile/language', 'Language'],
  ['/profile/time-zone', 'Time zone'],
  ['/profile/groups', 'My groups'],
])('opens at the address %s the page with the heading "%s"', async (path, heading) => {
  await openAppAt(path);

  const title = await screen.findByRole('heading', { level: 1, name: heading });

  expect(title).toBeVisible();
  expect(document.title).toBe(`${heading} - ILP`);
});

it.each([
  ['/lessons', 'teacher', 'en', 'Lessons'],
  ['/profile', 'teacher', 'en', 'Profile'],
  ['/library', 'teacher', 'en', 'Library'],
  ['/today', 'learner', 'en', 'Today'],
  ['/profile', 'learner', 'en', 'Profile'],
  ['/lessons', 'teacher', 'ru', 'Занятия'],
  ['/profile', 'teacher', 'ru', 'Профиль'],
  ['/today', 'learner', 'ru', 'Сегодня'],
  ['/library', 'learner', 'ru', 'Полка'],
  ['/profile', 'learner', 'ru', 'Профиль'],
] as const)(
  'names the section %s of a user with the role %s in the language %s "%s" in the menu and in the heading',
  async (path, role, language, name) => {
    await openAppAt(path, {
      ...(role === 'teacher' ? teacher : learner),
      interfaceLanguage: language,
    });

    const heading = await screen.findByRole('heading', { level: 1, name });
    const chosen = within(screen.getByRole('navigation')).getByRole('link', { current: 'page' });

    expect(heading).toBeVisible();
    expect(chosen).toHaveAccessibleName(name);
  },
);

it.each([
  ['/students', teacher, 'Students'],
  ['/level', learner, 'Уровень'],
] as const)(
  'opens the page %s by its address, though its section is not in the menu yet',
  async (path, user, name) => {
    await openAppAt(path, user);

    const heading = await screen.findByRole('heading', { level: 1, name });
    const menu = screen.getByRole('navigation');

    expect(heading).toBeVisible();
    expect(within(menu).queryByRole('link', { name })).not.toBeInTheDocument();
  },
);

it('gives a page of one thing the whole phone, and the menu back to what stands in place of it', async () => {
  const shell = () => document.querySelector('[data-no-menu-on-phone]');
  await openAppAt('/library/materials/2/flagged');
  await screen.findByRole('heading', { level: 1, name: 'Flagged places' });
  expect(shell()).not.toBeNull();
  expect(shell()!.querySelector('[data-page-failed]')).toBeNull();
  await act(() => router.navigate('/library'));
  await screen.findByRole('heading', { level: 1, name: 'Library' });
  expect(shell()).toBeNull();

  silenceTheErrorLog();
  server.use(
    http.get(PLACES_PATH, () =>
      HttpResponse.json(problem(404, 'material.not-found'), { status: 404 }),
    ),
  );
  await act(() => router.navigate('/library/materials/3/flagged'));
  await screen.findByRole('heading', { level: 1, name: 'Nothing found' });
  expect(shell()!.querySelector('[data-page-failed]')).not.toBeNull();
});

it('shows over the heading of the page what has happened with what to do about it', async () => {
  await openAppAt('/library/materials/2/flagged');
  const heading = await screen.findByRole('heading', { level: 1, name: 'Flagged places' });

  act(() =>
    useToasts.getState().offer({
      says: 'library:places.excluded',
      offers: { label: 'library:places.return', onAct: () => {}, waitsFor: [] },
    }),
  );

  const message = screen.getByText('Exercise excluded');
  expect(screen.getByRole('main')).toContainElement(message);
  expect(message.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it('opens the correction of the e-mail to a user whose address is not confirmed', async () => {
  await openAppAt('/profile/email', { ...teacherAndLearner, emailConfirmed: false });

  expect(await screen.findByRole('heading', { level: 1, name: 'E-mail' })).toBeVisible();
});

it('opens for a user with both roles the section of the last time on the device', async () => {
  useCurrentRole.setState({ role: 'learner', section: '/profile' });

  await openAppAt('/sign-in');

  expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(address()).toBe('/profile');
});

it('opens for a user with both roles the lessons on a new device', async () => {
  await openAppAt('/sign-in');

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(address()).toBe('/lessons');
});

it('opens the sign-in page for a guest, without an address to return to', async () => {
  await openAppAt('/sign-in', GUEST);

  const title = await screen.findByRole('heading', { level: 1, name: 'Sign in' });

  expect(title).toBeVisible();
  expect(document.title).toBe('Sign in - ILP');
  expect(address()).toBe('/sign-in');
});

it('opens the page of a new account for a guest', async () => {
  await openAppAt('/create-account', GUEST);

  expect(await screen.findByRole('heading', { level: 1, name: 'Create account' })).toBeVisible();
  expect(address()).toBe('/create-account');
});

it.each([
  ['/forgot-password', 'Forgot password'],
  ['/password-reset', 'New password'],
  ['/email-confirmation', 'E-mail confirmation'],
])('opens %s for a guest', async (path, name) => {
  await openAppAt(path, GUEST);

  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  expect(address()).toBe(path);
});

it.each([
  ['/password-reset', 'New password'],
  ['/email-confirmation', 'E-mail confirmation'],
])('opens %s for a signed-in user too', async (path, name) => {
  await openAppAt(path, teacher);

  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  expect(address()).toBe(path);
});

it('sends a user who is signed in from the page of a new account to the home page', async () => {
  await openAppAt('/create-account', teacher);

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});

it('opens the sign-in page for a guest at the address of the application itself', async () => {
  await openAppAt('/', GUEST);

  const title = await screen.findByRole('heading', { level: 1, name: 'Sign in' });

  expect(title).toBeVisible();
  expect(router.state.location.pathname).toBe('/sign-in');
});

it.each([
  ['a teacher', teacher, 'Lessons', '/lessons'],
  ['a user with both roles', teacherAndLearner, 'Lessons', '/lessons'],
])(
  'opens the home page for %s at the address of the application itself',
  async (_, user, heading, home) => {
    await openAppAt('/', user);

    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(address()).toBe(home);
  },
);

it('sends a guest from a closed page to the sign-in page and remembers the page', async () => {
  await openAppAt('/library/upload?level=A2', GUEST);

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(address()).toBe('/sign-in?from=%2Flibrary%2Fupload%3Flevel%3DA2');
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
});

it('returns a user who is signed in from the sign-in page to the remembered page', async () => {
  await openAppAt('/sign-in?from=%2Flibrary%2Fupload%3Flevel%3DA2', teacher);

  expect(await screen.findByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  expect(address()).toBe('/library/upload?level=A2');
});

it('remembers the place inside the page a guest has opened', async () => {
  await openAppAt('/library/upload?level=A2#content', GUEST);

  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  expect(address()).toBe('/sign-in?from=%2Flibrary%2Fupload%3Flevel%3DA2%23content');
});

it('opens the home page when the remembered address leads to another site', async () => {
  await openAppAt(`/sign-in?from=${encodeURIComponent('/\t/example.com/level')}`, teacher);

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(address()).toBe('/lessons');
});

it.each(['/Students', '/students/', '/STUDENTS/7', '/%73tudents'])(
  'sends a learner from a page of a teacher to the home page, the address is spelled %s',
  async (spelling) => {
    await openAppAt(spelling, { ...learner, interfaceLanguage: 'en' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    expect(address()).toBe('/today');
  },
);

it('sends a teacher from a page of a learner to the lessons', async () => {
  await openAppAt('/today', teacher);

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(address()).toBe('/lessons');
});

it('shows a learner the interface in the language of the profile and remembers it on the device', async () => {
  await openAppAt('/lessons', learner);

  expect(await screen.findByRole('heading', { level: 1, name: 'Сегодня' })).toBeVisible();
  expect(address()).toBe('/today');
  expect(localStorage.getItem('ilp.language')).toBe('ru');
});

it('tells that the page is loading, without the menu, until it is known who has signed in', async () => {
  const answer = anAnswerHeldBack();
  server.use(
    http.get(ME_PATH, async () => {
      await answer.held();
      return HttpResponse.json(teacher);
    }),
  );
  await router.navigate('/lessons');

  render(<App />);

  expect(await within(await screen.findByRole('main')).findByRole('status')).toHaveTextContent(
    'Loading…',
  );
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  answer.letItGo();
  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});

it('says that the page did not open when the server cannot tell who has signed in', async () => {
  silenceTheErrorLog();
  server.use(
    http.get(ME_PATH, () => HttpResponse.json(problem(400, 'bad-request'), { status: 400 })),
  );
  await router.navigate('/lessons');

  render(<App />);

  const message = await screen.findByText('This page failed to open');
  expect(message.closest('[role="alert"]')).toHaveTextContent('It did not work.');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(useToasts.getState().toasts).toEqual([]);
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('opens the sign-in page with a message when the session ends in the middle of the work', async () => {
  silenceTheErrorLog();
  server.use(
    http.get('/api/v1/things', () =>
      HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    ),
  );
  await openAppAt('/library/upload?level=A2', teacher);
  await screen.findByRole('heading', { level: 1, name: 'Upload material' });

  await act(async () => {
    await queryClient
      .fetchQuery({ queryKey: ['things'], queryFn: () => request('/api/v1/things') })
      .catch(() => {});
  });

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(address()).toBe('/sign-in?from=%2Flibrary%2Fupload%3Flevel%3DA2');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Your session has ended. Sign in to continue where you stopped.',
  );
});

it('opens the sign-in page with a message when the server stops knowing the user', async () => {
  await openAppAt('/library/upload', teacher);
  await screen.findByRole('heading', { level: 1, name: 'Upload material' });
  server.use(nobodySignedIn);

  await act(() => queryClient.refetchQueries({ queryKey: ['me'] }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(address()).toBe('/sign-in?from=%2Flibrary%2Fupload');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Your session has ended. Sign in to continue where you stopped.',
  );
});

it('shows the sign-in page with the menu of a guest instead of the sections and with the choice of the other language', async () => {
  await openAppAt('/sign-in', GUEST);

  const russian = await screen.findByRole('button', { name: 'Русский' });

  expect(russian).toHaveAttribute('lang', 'ru');
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Account' })).toBeVisible();
});

it('opens the section a user has chosen in the menu', async () => {
  const user = userEvent.setup();
  await openAppAt('/lessons');
  const menu = await screen.findByRole('navigation', { name: 'Sections' });

  await user.click(within(menu).getByRole('link', { name: 'Profile' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/profile');
});

it('says that nothing is found at an unknown address and keeps the menu', async () => {
  await openAppAt('/no-such-page');

  const message = await within(await screen.findByRole('main')).findByRole('alert');

  expect(message).toHaveTextContent(/^Nothing found$/);
  expect(screen.getByRole('navigation', { name: 'Sections' })).toBeVisible();
});

it('lets a user skip the menu and go straight to the content', async () => {
  await openAppAt('/lessons');

  const skip = await screen.findByRole('link', { name: 'Skip to content' });

  expect(skip).toHaveAttribute('href', '#content');
  expect(screen.getByRole('main')).toHaveAttribute('id', 'content');
});

it('shows the pages in Russian after a guest has chosen Russian and remembers the choice', async () => {
  const user = userEvent.setup();
  await openAppAt('/sign-in', GUEST);

  await user.click(await screen.findByRole('button', { name: 'Русский' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Вход' })).toBeVisible();
  await waitFor(() => expect(i18n.resolvedLanguage).toBe('ru'));
  expect(localStorage.getItem('ilp.language')).toBe('ru');
});

it('keeps the sign-in page and shows the spare message when the list of languages is refused', async () => {
  silenceTheErrorLog();
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(400, 'bad-request'), { status: 400 })),
  );

  await openAppAt('/sign-in', GUEST);

  expect(await screen.findByText('It did not work.')).toBeVisible();
  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Русский' })).not.toBeInTheDocument();
});

it('shows a message a user can close', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(400, 'bad-request'), { status: 400 })),
  );
  await openAppAt('/sign-in', GUEST);
  const close = await screen.findByRole('button', { name: 'Close the message' });

  await user.click(close);

  expect(screen.queryByText('It did not work.')).not.toBeInTheDocument();
});

// The server of the sign-in: the answer "who am I" changes as the test says, the sign-in is accepted.
function aSignInWhoseAnswerChanges() {
  let whoAmI: () => Response = () =>
    HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
  server.use(
    http.get(ME_PATH, () => whoAmI()),
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  return {
    answers: (next: () => Response) => {
      whoAmI = next;
    },
  };
}

async function signInOnThePage() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('E-mail'), 'anna@example.com');
  await user.type(screen.getByLabelText('Password'), 'a long password of the teacher');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return user;
}

it('tells after Try again that the browser has not kept the session, when "who am I" failed after the sign-in', async () => {
  silenceTheErrorLog();
  const signIn = aSignInWhoseAnswerChanges();
  await router.navigate('/sign-in?from=%2Fprofile');
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  signIn.answers(() => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }));

  const user = await signInOnThePage();
  // The app asks twice more after a failure of the server, a second and then two seconds later.
  await screen.findByText('This page failed to open', undefined, { timeout: 5000 });
  signIn.answers(() => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }));
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(
    screen.getByText(
      'You have signed in, but the browser did not keep the session. Allow cookies for this site and sign in again.',
    ),
  ).toBeVisible();
});

it('goes on to the remembered page after Try again, when "who am I" failed after the sign-in and then names the user', async () => {
  silenceTheErrorLog();
  const signIn = aSignInWhoseAnswerChanges();
  await router.navigate('/sign-in?from=%2Fprofile');
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  signIn.answers(() => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }));

  const user = await signInOnThePage();
  // The app asks twice more after a failure of the server, a second and then two seconds later.
  await screen.findByText('This page failed to open', undefined, { timeout: 5000 });
  signIn.answers(() => HttpResponse.json(teacher));
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(address()).toBe('/profile');
  expect(screen.queryByText(/did not keep the session/)).not.toBeInTheDocument();
});

it('shows the failure of "who am I" after a saved change once, on the page and not in a message, before Try again', async () => {
  silenceTheErrorLog();
  let failing = false;
  server.use(
    http.get(ME_PATH, () =>
      failing
        ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
        : HttpResponse.json(teacher),
    ),
    http.patch(ME_PATH, () => {
      failing = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  await router.navigate('/profile/name');
  render(<App />);
  const user = userEvent.setup();
  const field = await screen.findByRole('textbox', { name: 'Name' });

  await user.clear(field);
  await user.type(field, 'Anna K.');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(
    await screen.findByText('This page failed to open', undefined, { timeout: 5000 }),
  ).toBeVisible();
  expect(screen.getAllByText('It did not work. Try again in a minute.')).toHaveLength(1);
  expect(useToasts.getState().toasts.filter((toast) => toast.kind === 'error')).toEqual([]);
});

describe('a material that may not be seen or is not there', () => {
  const refused = (status: number) => () =>
    HttpResponse.json(problem(status, 'common.refused'), { status });
  const ofTheMaterial = `${MATERIALS_PATH}/:id`;

  it.each([
    ['No access', 'the report', [http.get(REPORT_PATH, refused(403))]],
    ['Nothing found', 'the report', [http.get(REPORT_PATH, refused(404))]],
    [
      'Nothing found',
      'its state',
      [
        http.get(REPORT_PATH, () =>
          HttpResponse.json(problem(409, 'material.not-parsed'), { status: 409 }),
        ),
        http.get(ofTheMaterial, refused(404)),
      ],
    ],
  ])(
    'has the page "%s" when the server says so of %s, and no message',
    async (title, _, answers) => {
      silenceTheErrorLog();
      server.use(...answers);
      await openAppAt('/library/materials/2/report', teacher);

      expect(await screen.findByText(title)).toBeVisible();
      expect(useToasts.getState().toasts).toEqual([]);
    },
  );

  it('is asked about anew when it is opened again', async () => {
    silenceTheErrorLog();
    server.use(http.get(REPORT_PATH, refused(403), { once: true }));
    await openAppAt('/library/materials/2/report', teacher);
    await screen.findByText('No access');

    await userEvent.click(screen.getByRole('link', { name: 'Library' }));
    await screen.findByRole('heading', { level: 1, name: 'Library' });
    act(() => window.history.back());

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Clothes worksheet' }),
    ).toBeVisible();
  });

  it('is asked about anew when the same address is chosen again', async () => {
    silenceTheErrorLog();
    server.use(http.get(MATERIALS_PATH, refused(403), { once: true }));
    await openAppAt('/library', teacher);
    await screen.findByText('No access');

    await userEvent.click(screen.getByRole('link', { name: 'Library' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  });

  it('takes with it nothing of what was read or is still shown', async () => {
    silenceTheErrorLog();
    const answers = { failed: new Error('of a page on the screen'), read: 'read before' };
    queryClient.setQueryData(['read'], answers.read);
    await queryClient
      .fetchQuery({ queryKey: ['read'], queryFn: () => Promise.reject(answers.failed) })
      .catch(() => undefined);
    const shown = { queryKey: ['shown'], queryFn: () => Promise.reject(answers.failed) };
    const leave = new QueryObserver(queryClient, { ...shown, retry: false }).subscribe(() => {});
    await waitFor(() => expect(queryClient.getQueryState(['shown'])?.status).toBe('error'));
    server.use(http.get(REPORT_PATH, refused(404)));
    await openAppAt('/library/materials/2/report', teacher);

    await screen.findByText('Nothing found');

    expect(queryClient.getQueryData(['read'])).toBe(answers.read);
    expect(queryClient.getQueryState(['shown'])?.status).toBe('error');
    leave();
  });
});
