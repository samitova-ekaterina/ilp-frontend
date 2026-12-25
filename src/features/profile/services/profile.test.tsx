import type { MeResponse } from '../../../shared/models/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { shownMessages } from '../../../shared/testing/messages';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import {
  type ActionHook,
  afterWaiting,
  noteEveryActionDoneBut,
  sentForTheNextUser,
} from '../../../shared/testing/waitingAction';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  learner,
  ME_PATH,
  problem,
  server,
  teacher,
} from '../../../shared/testing/server';
import { isActionTakenBack, type OnceAtATime, takeBack } from '../../../shared/services/actions';
import { noteAnActionDone } from '../../../shared/services/laterChoices';
import { ChangedElsewhere } from '../../../shared/services/refusals';
import { askWhoAmIAnew } from '../../../shared/services/me';
import { useLearningLinks } from '../../../shared/services/learningLinks';
import {
  ApiError,
  AnswerOfAnEarlierSession,
  currentSession,
  startAnotherSession,
} from '../../../shared/services/request';
import { rememberThePause, useShownRefusal } from '../../../shared/services/shownRefusal';
import { chooseLanguage, languageOfTheTexts } from '../../../shared/i18n/i18n';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { anotherTab, aTurnForTheMessages } from '../../../shared/testing/otherTab';
import * as otherTabs from '../../../shared/services/otherTabs';
import { LINKS_CHANGED } from '../../../shared/services/otherTabs';
import { useGiveStatisticsConsent } from '../../../shared/services/statisticsConsent';
import {
  useChangePassword,
  useChangeProfile,
  useCorrectEmail,
  useLeaveGroup,
  useStartRole,
} from './profile';

const MEMBERSHIP_PATH = '/api/v1/groups/:id/membership';

// The three changes of the account take different bodies; the tests send each its own.
type Sending = () => { mutateAsync: (value: object) => Promise<void> };

beforeAll(async () => {
  await i18n.loadNamespaces('profile');
});

it.each([
  ['teaching', learner, ['learner', 'teacher'], 'You can teach now.'],
  ['learning', teacher, ['teacher', 'learner'], 'You can learn now.'],
] as const)(
  'asks the server for the role of %s, asks "who am I" anew and says it is done',
  async (kind, user, roles, done) => {
    let asked: string | null = null;
    server.use(
      http.put(`/api/v1/users/me/${kind}`, ({ request }) => {
        asked = new URL(request.url).pathname;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(ME_PATH, () => HttpResponse.json({ ...user, roles })),
    );
    const requests = newRequests();
    requests.setQueryData(['me'], user);
    const { result } = renderHook(() => useStartRole(kind), {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => result.current.mutateAsync());

    expect(asked).toBe(`/api/v1/users/me/${kind}`);
    expect(requests.getQueryData(['me'])).toEqual({ ...user, roles });
    expect(shownMessages()).toEqual([done]);
  },
);

it('says nothing is done when the server refuses the role', async () => {
  silenceTheErrorLog();
  server.use(http.put('/api/v1/users/me/teaching', () => new HttpResponse(null, { status: 500 })));
  const { result } = renderHook(() => useStartRole('teaching'), {
    wrapper: ({ children }) => withRequests(children),
  });

  await act(() => result.current.mutateAsync().catch(() => undefined));

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(shownMessages()).toEqual([]);
});

// Counts the lists of links asked after the first one, which the page of the groups shows.
function prepareTheLinks() {
  let asked = -1;
  server.use(
    http.get(LEARNING_LINKS_PATH, () => {
      asked += 1;
      return HttpResponse.json([]);
    }),
  );
  return () => asked;
}

// The page of the groups watches the links, so a new list of them is asked at once.
async function renderTheLeaving() {
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const view = renderHook(() => ({ leave: useLeaveGroup(), links: useLearningLinks() }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  await waitFor(() => expect(view.result.current.links.isSuccess).toBe(true));
  return view;
}

it.each([
  ['left', 204, null, [LINKS_CHANGED]],
  ['left already', 404, problem(404, 'common.not-found'), [LINKS_CHANGED]],
  ['not left', 409, problem(409, 'common.conflict'), []],
])('tells the other tabs of a group %s', async (_, status, body, told) => {
  silenceTheErrorLog();
  const tab = anotherTab();
  prepareTheLinks();
  server.use(
    http.delete(MEMBERSHIP_PATH, () =>
      body === null ? new HttpResponse(null, { status }) : HttpResponse.json(body, { status }),
    ),
  );
  const { result } = await renderTheLeaving();

  await act(() => result.current.leave.mutateAsync('g-7').catch(() => undefined));
  await aTurnForTheMessages();

  expect(tab.heard).toEqual(told);
  tab.close();
});

it('tells the other tabs of the group left before the own list is read anew', async () => {
  const tab = anotherTab();
  prepareTheLinks();
  server.use(http.delete(MEMBERSHIP_PATH, () => new HttpResponse(null, { status: 204 })));
  const { result } = await renderTheLeaving();
  const list = anAnswerHeldBack();
  server.use(
    http.get('/api/v1/learning-links', async () => {
      await list.held();
      return HttpResponse.json([]);
    }),
  );

  act(() => result.current.leave.mutate('g-7'));

  await waitFor(() => expect(tab.heard).toEqual([LINKS_CHANGED]));
  expect(result.current.leave.isPending).toBe(true);
  list.letItGo();
  await waitFor(() => expect(result.current.leave.isSuccess).toBe(true));
  tab.close();
});

it('leaves the group by its id, asks the links anew and says it is done', async () => {
  let left: string | null = null;
  server.use(
    http.delete(MEMBERSHIP_PATH, ({ params }) => {
      left = String(params.id);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const asked = prepareTheLinks();
  const { result } = await renderTheLeaving();

  await act(() => result.current.leave.mutateAsync('g-7 b'));

  expect(left).toBe('g-7 b');
  expect(asked()).toBe(1);
  expect(shownMessages()).toEqual(['You left the group.']);
});

it('takes "not found" as done: the user is not in the group any more', async () => {
  server.use(
    http.delete(MEMBERSHIP_PATH, () =>
      HttpResponse.json(problem(404, 'common.not-found'), { status: 404 }),
    ),
  );
  const asked = prepareTheLinks();
  const { result } = await renderTheLeaving();

  await act(() => result.current.leave.mutateAsync('g-7'));

  await waitFor(() => expect(result.current.leave.isSuccess).toBe(true));
  expect(asked()).toBe(1);
  expect(shownMessages()).toEqual(['You left the group.']);
});

it.each([
  ['404 with another reason', 404, problem(404, 'common.other')],
  ['404 without a reason', 404, null],
  ['409 with the reason of "not found"', 409, problem(409, 'common.not-found')],
  ['403', 403, problem(403, 'auth.forbidden')],
  ['500', 500, null],
])('reports %s as a failure and keeps the links', async (_, status, body) => {
  silenceTheErrorLog();
  server.use(
    http.delete(MEMBERSHIP_PATH, () =>
      body === null ? new HttpResponse(null, { status }) : HttpResponse.json(body, { status }),
    ),
  );
  const asked = prepareTheLinks();
  const { result } = await renderTheLeaving();

  await act(() => result.current.leave.mutateAsync('g-7').catch(() => undefined));

  await waitFor(() => expect(result.current.leave.error).toMatchObject({ status }));
  expect(asked()).toBe(0);
  expect(shownMessages()).toEqual([]);
});

it.each([
  ['the name', { displayName: 'Liza' }],
  ['the language', { interfaceLanguage: 'ru' }],
  ['the time zone', { timeZone: 'Asia/Tokyo' }],
])('sends a change of %s as JSON and asks "who am I" anew', async (_, change) => {
  let sent: { method: string; type: string | null; body: unknown } | null = null;
  let asked = 0;
  server.use(
    http.patch(ME_PATH, async ({ request }) => {
      sent = {
        method: request.method,
        type: request.headers.get('Content-Type'),
        body: await request.json(),
      };
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json({ ...learner, ...change });
    }),
  );
  const requests = newRequests();
  const { result } = renderHook(() => useChangeProfile('name'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync(change));

  expect(sent).toEqual({ method: 'PATCH', type: 'application/json', body: change });
  expect(asked).toBe(1);
  expect(requests.getQueryData(['me'])).toEqual({ ...learner, ...change });
});

it.each([
  [
    'the correction of the e-mail',
    '/api/v1/users/me/email',
    (() => useCorrectEmail()) as Sending,
    { email: 'new@example.com', currentPassword: 'the old one' },
  ],
  [
    'the change of the password',
    '/api/v1/users/me/password',
    (() => useChangePassword()) as Sending,
    { currentPassword: 'the old one', password: 'a new long password' },
  ],
] as const)('sends %s with PUT as JSON and asks "who am I" anew', async (_, path, hook, body) => {
  let sent: { type: string | null; body: unknown } | null = null;
  let asked = 0;
  server.use(
    http.put(path, async ({ request }) => {
      sent = { type: request.headers.get('Content-Type'), body: await request.json() };
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(learner);
    }),
  );
  const { result } = renderHook(hook, { wrapper: ({ children }) => withRequests(children) });

  await act(() => result.current.mutateAsync(body));

  expect(sent).toEqual({ type: 'application/json', body });
  expect(asked).toBe(1);
});

it.each([
  ['name', (() => useChangeProfile('name')) as Sending],
  ['timeZone', (() => useChangeProfile('time-zone')) as Sending],
  ['language', (() => useChangeProfile('language')) as Sending],
  ['email', (() => useCorrectEmail()) as Sending],
  ['password', (() => useChangePassword()) as Sending],
])(
  'marks a change of the row %s as shown by its form, names the form and asks nothing anew after a refusal',
  async (row, hook) => {
    silenceTheErrorLog();
    let asked = 0;
    server.use(
      http.patch(ME_PATH, () =>
        HttpResponse.json(problem(400, 'common.bad-request'), { status: 400 }),
      ),
      http.put('/api/v1/users/me/:what', () =>
        HttpResponse.json(problem(400, 'common.bad-request'), { status: 400 }),
      ),
      http.get(ME_PATH, () => {
        asked += 1;
        return HttpResponse.json(learner);
      }),
    );
    const requests = newRequests();
    const { result } = renderHook(hook, {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => result.current.mutateAsync({}).catch(() => undefined));

    expect(requests.getMutationCache().getAll()[0]?.meta).toMatchObject({
      refusalShownByForm: true,
      nameOfTheForm: `profile:rows.${row}`,
    });
    expect(asked).toBe(0);
  },
);

it('shows the saved name after two changes in a row, also when the first answer "who am I" comes last', async () => {
  let letTheFirstAnswerGo = () => {};
  const untilTheNameIsSaved = new Promise<void>((resolve) => {
    letTheFirstAnswerGo = resolve;
  });
  let asked = 0;
  server.use(
    http.put('/api/v1/users/me/statistics-consent', () => new HttpResponse(null, { status: 204 })),
    http.patch(ME_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, async () => {
      asked += 1;
      if (asked === 1) {
        await untilTheNameIsSaved;
        return HttpResponse.json({ ...learner, displayName: 'Anna' });
      }
      return HttpResponse.json({ ...learner, displayName: 'Zoe' });
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], { ...learner, displayName: 'Anna' });
  const { result } = renderHook(
    () => ({ statistics: useGiveStatisticsConsent(), profile: useChangeProfile('name') }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const statistics = result.current.statistics.mutateAsync(true);
  await waitFor(() => expect(asked).toBe(1));

  await act(() => result.current.profile.mutateAsync({ displayName: 'Zoe' }));
  letTheFirstAnswerGo();
  await act(() => statistics);

  expect(requests.getQueryData(['me'])).toMatchObject({ displayName: 'Zoe' });
});

it.each([
  ['the profile', () => useChangeProfile('name'), { displayName: 'Zoe' }, 'patch', ME_PATH],
  [
    'the e-mail',
    () => useCorrectEmail(),
    { email: 'zoe@example.com' },
    'put',
    '/api/v1/users/me/email',
  ],
  [
    'the password',
    () => useChangePassword(),
    { currentPassword: 'an old password', newPassword: 'a new long password' },
    'put',
    '/api/v1/users/me/password',
  ],
] as const)(
  'keeps a change of %s done when "who am I" fails after it, and leaves the failure to the frame',
  async (_, hook, body, method, path) => {
    silenceTheErrorLog();
    server.use(
      http[method](path, () => new HttpResponse(null, { status: 204 })),
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const { result } = renderHook(() => (hook as Sending)(), {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => result.current.mutateAsync(body));

    expect(requests.getQueryState(['me'])?.status).toBe('error');
  },
);

it('keeps a new role done when "who am I" fails after it', async () => {
  silenceTheErrorLog();
  server.use(
    http.put('/api/v1/users/me/teaching', () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useStartRole('teaching'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync());

  expect(shownMessages()).toEqual(['You can teach now.']);
  expect(requests.getQueryState(['me'])?.status).toBe('error');
});

// The answer "who am I" after a change waits until the test lets it go, so the user can change in the meantime.
function whoAmIHeldBack(user: typeof learner) {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.get(ME_PATH, async () => {
      asked = true;
      await untilLetGo;
      return HttpResponse.json(user);
    }),
  );
  return { letItGo, asked: () => asked };
}

it('says nothing about a new role when the user has changed while "who am I" was asked', async () => {
  server.use(http.put('/api/v1/users/me/teaching', () => new HttpResponse(null, { status: 204 })));
  const held = whoAmIHeldBack({ ...learner, roles: ['learner', 'teacher'] });
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useStartRole('teaching'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const started = result.current.mutateAsync().catch((error: unknown) => error);
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  expect(await started).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(shownMessages()).toEqual([]);
});

it('says nothing about a left group when the user has changed while the links were asked', async () => {
  let left = false;
  server.use(
    http.delete(MEMBERSHIP_PATH, () => {
      left = true;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(LEARNING_LINKS_PATH, () => {
      if (left) {
        startAnotherSession();
      }
      return HttpResponse.json([]);
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const links = renderHook(() => useLearningLinks(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  await waitFor(() => expect(links.result.current.isSuccess).toBe(true));
  const { result } = renderHook(() => useLeaveGroup(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  const error = await result.current.mutateAsync('group-1').catch((failure: unknown) => failure);

  expect(left).toBe(true);
  expect(error).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(shownMessages()).toEqual([]);
});

it.each([
  ['the name', () => useChangeProfile('name'), { displayName: 'Anna' }, 'patch', ME_PATH],
  [
    'the e-mail',
    () => useCorrectEmail(),
    { email: 'anna@example.com', currentPassword: 'a password' },
    'put',
    '/api/v1/users/me/email',
  ],
  [
    'the password',
    () => useChangePassword(),
    { currentPassword: 'a password', newPassword: 'a new long password' },
    'put',
    '/api/v1/users/me/password',
  ],
  [
    'the role of a teacher',
    () => useStartRole('teaching'),
    undefined,
    'put',
    '/api/v1/users/me/teaching',
  ],
  [
    'the role of a learner',
    () => useStartRole('learning'),
    undefined,
    'put',
    '/api/v1/users/me/learning',
  ],
  ['leaving a group', () => useLeaveGroup(), 'group-1', 'delete', MEMBERSHIP_PATH],
] as const)(
  'does not send %s for the next user when it waited for the network',
  async (_, useAction, variables, method, path) => {
    const sent = await sentForTheNextUser(useAction, variables, method, path);

    expect(sent).toBe(0);
  },
);

it('asks "who am I" after a refused correction of the e-mail only when the address is confirmed already', async () => {
  let asked = 0;
  server.use(
    http.put('/api/v1/users/me/email', () =>
      HttpResponse.json(problem(400, 'auth.invalid-credentials'), { status: 400 }),
    ),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(learner);
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useCorrectEmail(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() =>
    result.current
      .mutateAsync({ email: 'new@example.com', currentPassword: 'wrong' })
      .catch(() => undefined),
  );

  expect(asked).toBe(0);
  expect(shownMessages()).toEqual([]);
});

it('gives a failure of the correction without a description as it is', async () => {
  silenceTheErrorLog();
  server.use(http.put('/api/v1/users/me/email', () => new HttpResponse('broken', { status: 500 })));
  const { result } = renderHook(() => useCorrectEmail(), {
    wrapper: ({ children }) => withRequests(children),
  });

  const error = await act(() =>
    result.current
      .mutateAsync({ email: 'new@example.com', currentPassword: 'a password' })
      .catch((failure: unknown) => failure),
  );

  expect(error).toMatchObject({ name: 'ApiError', status: 500, problem: null });
  expect(shownMessages()).toEqual([]);
});

it.each([
  ['teaching', () => useStartRole('teaching'), undefined],
  ['name', () => useChangeProfile('name'), { displayName: 'Liza' }],
] as const)('lets %s be asked again once it has ended', async (name, useAction, value) => {
  server.use(
    http.put('/api/v1/users/me/teaching', () => new HttpResponse(null, { status: 204 })),
    http.patch(ME_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => ({ action: useAction(), onItsWay: useOnItsWay(name) }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  act(() => {
    askOnce(name);
    (result.current.action.mutate as (value: unknown) => void)(value);
  });
  await waitFor(() => expect(result.current.action.isSuccess).toBe(true));

  expect(result.current.onItsWay).toBe(false);
});

it('leaves a group also when the list of groups is not loaded', async () => {
  server.use(
    http.delete(MEMBERSHIP_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(LEARNING_LINKS_PATH, () => HttpResponse.json([])),
  );
  const requests = newRequests();
  const { result } = renderHook(() => useLeaveGroup(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync('group-1'));

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
});

describe('the own address corrected here', () => {
  const NEW = 'Anna.New@Example.com';
  const corrected = { ...learner, email: 'anna.new@example.com' };

  function theCorrection() {
    const other = anotherTab();
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const { result } = renderHook(() => useCorrectEmail(), {
      wrapper: ({ children }) => withRequests(children, requests),
    });
    const start = () =>
      result.current
        .mutateAsync({ email: NEW, currentPassword: 'a password' })
        .catch(() => undefined);
    return { other, requests, start, send: () => act(start), session: currentSession() };
  }

  it('is taken for the same user and told to the other tabs before and after the answer', async () => {
    server.use(
      http.put('/api/v1/users/me/email', () => new HttpResponse(null, { status: 204 })),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, send, session } = theCorrection();

    await send();

    expect(currentSession()).toBe(session);
    await waitFor(() =>
      expect(other.heard).toEqual([
        { address: NEW, state: 'sent' },
        { done: 'email', pressedAt: expect.any(Number) as number },
        { address: NEW, state: 'accepted' },
      ]),
    );
    other.close();
  });

  it('names the same user also in an answer that comes before the one of the correction', async () => {
    const held = anAnswerHeldBack();
    server.use(
      http.put('/api/v1/users/me/email', async () => {
        await held.held();
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, requests, send, session } = theCorrection();
    const sent = send();
    await waitFor(() => expect(held.asked()).toBe(1));

    await askWhoAmIAnew(requests);
    held.letItGo();
    await sent;

    expect(requests.getQueryData(['me'])).toEqual(corrected);
    expect(currentSession()).toBe(session);
    other.close();
  });

  it.each([
    ['refused', 400],
    ['refused by a pause', 429],
    ['lost in a failure of the server', 500],
    ['without any answer', null],
  ])('is of another user in the next answer when the correction is %s', async (_, status) => {
    silenceTheErrorLog();
    server.use(
      http.put('/api/v1/users/me/email', () =>
        status === null
          ? HttpResponse.error()
          : HttpResponse.json(problem(status, 'common.validation'), { status }),
      ),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, requests, send, session } = theCorrection();

    await send();
    await askWhoAmIAnew(requests);

    expect(currentSession()).not.toBe(session);
    await waitFor(() =>
      expect(other.heard).toEqual([
        { address: NEW, state: 'sent' },
        { address: NEW, state: 'failed' },
      ]),
    );
    other.close();
  });

  it('taken back before it was sent takes nothing back from the same address sent after it', async () => {
    const token = anAnswerHeldBack();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    server.use(
      http.get('/api/v1/languages', async () => {
        await token.held();
        document.cookie = 'XSRF-TOKEN=a-token; Path=/';
        return HttpResponse.json([]);
      }),
      http.put('/api/v1/users/me/email', () => new HttpResponse(null, { status: 204 })),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, start, session } = theCorrection();
    const first = start();
    await waitFor(() => expect(token.asked()).toBe(1));
    act(() => takeBack('email'));
    const second = start();

    token.letItGo();
    await act(() => Promise.all([first, second]));

    expect(currentSession()).toBe(session);
    await waitFor(() =>
      expect(other.heard).toEqual([
        { address: NEW, state: 'sent' },
        { done: 'email', pressedAt: expect.any(Number) as number },
        { address: NEW, state: 'accepted' },
      ]),
    );
    other.close();
  });

  it('taken back after a refused token takes nothing back from the same address sent anew', async () => {
    const token = anAnswerHeldBack();
    const answer = anAnswerHeldBack();
    let tries = 0;
    document.cookie = 'XSRF-TOKEN=refused; Path=/';
    server.use(
      http.get('/api/v1/languages', async () => {
        await token.held();
        document.cookie = 'XSRF-TOKEN=a-token; Path=/';
        return HttpResponse.json([]);
      }),
      http.put('/api/v1/users/me/email', async () => {
        tries += 1;
        if (tries === 1) {
          return HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 });
        }
        await answer.held();
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, start, session, requests } = theCorrection();
    const first = start();
    await waitFor(() => expect(token.asked()).toBe(1));
    act(() => takeBack('email'));
    const second = start();
    await waitFor(() => expect(answer.asked()).toBe(1));

    token.letItGo();
    await act(() => first);
    await act(() => askWhoAmIAnew(requests));

    expect(currentSession()).toBe(session);
    answer.letItGo();
    await act(() => second);
    await waitFor(() =>
      expect(other.heard).toEqual([
        { address: NEW, state: 'sent' },
        { address: NEW, state: 'failed' },
        { address: NEW, state: 'sent' },
        { done: 'email', pressedAt: expect.any(Number) as number },
        { address: NEW, state: 'accepted' },
      ]),
    );
    other.close();
  });

  it('is expected only once accepted in a tab that cannot hear the other tabs', async () => {
    const hearing = vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    silenceTheErrorLog();
    server.use(
      http.put('/api/v1/users/me/email', () => HttpResponse.error()),
      http.get(ME_PATH, () => HttpResponse.json(learner), { once: true }),
      http.get(ME_PATH, () => HttpResponse.json(corrected)),
    );
    const { other, requests, send, session } = theCorrection();

    await send();
    await askWhoAmIAnew(requests);

    hearing.mockRestore();
    expect(currentSession()).not.toBe(session);
    expect(other.heard).not.toContainEqual({ address: NEW, state: 'sent' });
    other.close();
  });
});

it.each([
  ['user.email-already-confirmed', true],
  ['user.email-taken', false],
])(
  'marks the refusal %s of an e-mail as one its form does not show again: %s',
  async (code, may) => {
    silenceTheErrorLog();
    const refused = problem(409, code);
    server.use(
      http.put('/api/v1/users/me/email', () => HttpResponse.json(refused, { status: 409 })),
      http.get(ME_PATH, () => HttpResponse.json(learner)),
    );
    const requests = newRequests();
    const { result } = renderHook((() => useCorrectEmail()) as Sending, {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => result.current.mutateAsync({}).catch(() => undefined));

    const meta = requests.getMutationCache().getAll()[0]?.meta;
    expect(meta?.mayBeOnAnotherScreen?.(new ApiError(409, refused))).toBe(may);
  },
);

describe('the language of the screen after a change', () => {
  afterEach(() => i18n.changeLanguage('en'));

  function changing(me: () => Response, action: 'name' | 'language' = 'language') {
    server.use(
      http.patch(ME_PATH, () => new HttpResponse(null, { status: 204 })),
      http.get(ME_PATH, me),
    );
    return renderHook((() => useChangeProfile(action)) as Sending, {
      wrapper: ({ children }) => withRequests(children),
    }).result;
  }

  it('is the one the profile names, when another tab has saved it since', async () => {
    const result = changing(() => HttpResponse.json({ ...learner, interfaceLanguage: 'ru' }));

    await act(() => result.current.mutateAsync({ interfaceLanguage: 'en' }));

    expect(languageOfTheTexts()).toBe('ru');
  });

  it('is the one chosen when the profile cannot be read', async () => {
    silenceTheErrorLog();
    const result = changing(() =>
      HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 }),
    );

    await act(() => result.current.mutateAsync({ interfaceLanguage: 'ru' }));

    expect(languageOfTheTexts()).toBe('ru');
  });

  it('stays after a change of another row, whatever the profile names', async () => {
    const result = changing(
      () => HttpResponse.json({ ...learner, interfaceLanguage: 'ru' }),
      'name',
    );

    localStorage.removeItem('ilp.language');

    await act(() => result.current.mutateAsync({ displayName: 'Nina' }));

    expect(languageOfTheTexts()).toBe('en');
    expect(localStorage.getItem('ilp.language')).toBeNull();
  });

  it('is kept for the next visit when another row is saved while it is still being chosen', async () => {
    let turn = () => {};
    vi.spyOn(i18n, 'changeLanguage').mockImplementationOnce(
      () => new Promise((resolve) => (turn = () => resolve(i18n.t))),
    );
    const result = changing(() => HttpResponse.json(learner), 'name');
    const choice = chooseLanguage('ru');

    await act(() => result.current.mutateAsync({ displayName: 'Nina' }));
    turn();
    await choice;

    expect(localStorage.getItem('ilp.language')).toBe('ru');
  });

  it('is not turned for the next user', async () => {
    let changed = false;
    const result = changing(() => {
      if (!changed) {
        changed = true;
        startAnotherSession();
      }
      return HttpResponse.json({ ...learner, interfaceLanguage: 'ru' });
    });

    await act(() => result.current.mutateAsync({ interfaceLanguage: 'ru' }).catch(() => undefined));

    expect(languageOfTheTexts()).toBe('en');
  });
});

describe('what another tab has made out of date before it is sent', () => {
  type Row = {
    row: OnceAtATime;
    useAction: ActionHook;
    method: 'patch' | 'put';
    path: string;
    later: Partial<MeResponse>;
  };
  const rows: Row[] = [
    {
      row: 'name',
      useAction: () => useChangeProfile('name'),
      method: 'patch',
      path: ME_PATH,
      later: { displayName: 'Later' },
    },
    {
      row: 'time-zone',
      useAction: () => useChangeProfile('time-zone'),
      method: 'patch',
      path: ME_PATH,
      later: { timeZone: 'Etc/UTC' },
    },
    {
      row: 'language',
      useAction: () => useChangeProfile('language'),
      method: 'patch',
      path: ME_PATH,
      later: { interfaceLanguage: 'pl' },
    },
    {
      row: 'email',
      useAction: useCorrectEmail,
      method: 'put',
      path: '/api/v1/users/me/email',
      later: { email: 'later@example.com' },
    },
  ];

  function pressed({ useAction, method, path }: Row) {
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    return { useAction, method, path, variables: { email: 'before@example.com' }, requests };
  }

  it.each(rows)('$row: not sent over other data saved there, and told why', async (one) => {
    const action = pressed(one);

    const { sent, error } = await afterWaiting(action, () =>
      action.requests.setQueryData(['me'], { ...learner, ...one.later }),
    );

    expect(error).toBeInstanceOf(ChangedElsewhere);
    expect(sent).toBe(0);
  });

  it.each(rows)('$row: not sent over the same data saved there again', async (one) => {
    const { sent, error } = await afterWaiting(pressed(one), () => noteAnActionDone(one.row));

    expect(error).toBeInstanceOf(ChangedElsewhere);
    expect(sent).toBe(0);
  });

  it.each(rows)('$row: sent when something else is saved there', async (one) => {
    const action = pressed(one);
    server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));

    const { sent, error } = await afterWaiting(action, () => {
      noteEveryActionDoneBut(one.row);
      action.requests.setQueryData(['me'], { ...learner, statisticsConsent: true });
    });

    expect(error).toBeNull();
    expect(sent).toBe(1);
  });

  it.each([
    ['teaching', learner],
    ['learning', teacher],
  ] as const)(
    'the role of %s got there: not asked for again, with nothing to tell',
    async (kind, user) => {
      const requests = newRequests();
      requests.setQueryData(['me'], user);

      const { sent, error } = await afterWaiting(
        {
          useAction: () => useStartRole(kind),
          method: 'put',
          path: `/api/v1/users/me/${kind}`,
          requests,
        },
        () => requests.setQueryData(['me'], { ...user, roles: ['learner', 'teacher'] }),
      );

      expect(isActionTakenBack(error)).toBe(true);
      expect(sent).toBe(0);
    },
  );

  it.each([
    {
      what: 'the role of teaching',
      useAction: () => useStartRole('teaching'),
      path: 'me/teaching',
    },
    {
      what: 'the role of learning',
      useAction: () => useStartRole('learning'),
      path: 'me/learning',
    },
    { what: 'the password', useAction: useChangePassword, path: 'me/password' },
  ])('$what: sent whatever is saved there', async ({ useAction, path }) => {
    server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));

    const { sent } = await afterWaiting(
      { useAction, method: 'put', path: `/api/v1/users/${path}`, variables: {} },
      () => noteEveryActionDoneBut(),
    );

    expect(sent).toBe(1);
  });
});

it.each([
  ['ends once the address is corrected', 204, learner.email, false],
  ['stays when the correction is refused', 400, learner.email, true],
  [
    'stays when the profile named the corrected address before the answer',
    204,
    'zoe@example.com',
    true,
  ],
])('the pause of a new letter %s', async (_, status, shown, waiting) => {
  silenceTheErrorLog();
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  server.use(
    http.put('/api/v1/users/me/email', () => new HttpResponse(null, { status })),
    http.get(ME_PATH, () => HttpResponse.json(learner)),
  );
  rememberThePause('confirmation-letter', { code: 'auth.too-many-attempts', waitSeconds: 60 });
  const requests = newRequests();
  requests.setQueryData(['me'], { ...learner, email: shown });
  const { result } = renderHook(
    () => ({ email: useCorrectEmail(), letter: useShownRefusal('confirmation-letter') }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await act(() =>
    result.current.email
      .mutateAsync({ email: ' Zoe@example.com ', currentPassword: 'a password' })
      .catch(() => undefined),
  );

  expect(result.current.letter.waiting).toBe(waiting);
});

// The answer to the first try is lost, and the tab hears nothing of the others: only the data tell whose choice they are.
describe.each([
  ['name', { displayName: '  Nina ' }, { displayName: 'Nina' }, { displayName: 'Later' }],
  ['name', { displayName: 'Draft' }, { displayName: 'Draft' }, { displayName: 'null' }],
  ['time-zone', { timeZone: 'Europe/Riga' }, { timeZone: 'Europe/Riga' }, { timeZone: 'UTC' }],
  [
    'language',
    { interfaceLanguage: 'ru' },
    { interfaceLanguage: 'ru' },
    { interfaceLanguage: 'lt' },
  ],
] as const)('a change of the %s to %o whose answer was lost', (action, change, own, others) => {
  async function pressedAgainWhen(saved: Partial<MeResponse>) {
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    let sent = 0;
    server.use(
      http.get(ME_PATH, () => HttpResponse.json({ ...learner, ...(sent > 0 && saved) })),
      http.patch(ME_PATH, () => {
        sent += 1;
        return sent === 1 ? HttpResponse.error() : new HttpResponse(null, { status: 204 });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const { result } = renderHook(() => useChangeProfile(action), {
      wrapper: ({ children }) => withRequests(children, requests),
    });
    await act(() => result.current.mutateAsync(change).catch(() => undefined));
    const again = await act(() => result.current.mutateAsync(change).catch((e: unknown) => e));
    return { sent, again };
  }

  it('goes again when the server has kept it', async () => {
    expect(await pressedAgainWhen(own)).toEqual({ sent: 2, again: undefined });
  });

  it('does not go over a later choice of another tab', async () => {
    const { sent, again } = await pressedAgainWhen(others);

    expect(again).toBeInstanceOf(ChangedElsewhere);
    expect(sent).toBe(1);
  });
});
