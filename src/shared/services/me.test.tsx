import { onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { silenceTheErrorLog } from '../testing/log';
import { newRequests, withRequests } from '../testing/render';
import {
  learner,
  ME_PATH,
  nobodySignedIn,
  problem,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../testing/server';
import type { MeResponse } from '../models/api';
import { rolesOf } from '../models/role';
import { askOnce, endTheLink, numberOf, ofTheLink, useResultOfTheLink } from './actions';
import type { Correction } from './otherTabs';
import * as otherTabs from './otherTabs';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { anotherTab } from '../testing/otherTab';
import {
  askWhetherStillSignedIn,
  askWhoAmIAnew,
  fetchMe,
  forgetThePauseOfTheAddressBefore,
  forgetTheUser,
  hasMissedAChange,
  isTheSameUser,
  ME_KEY,
  nobodyIsKnown,
  noteTheCorrection,
  showAtOnce,
  showTheChange,
  takeTheChangeOfAnotherTab,
  theUserHasChanged,
  useChangesOfTheUser,
  useMe,
} from './me';
import { rememberThePause, useShownRefusal } from './shownRefusal';
import { AnswerOfAnEarlierSession, currentSession, request, startAnotherSession } from './request';
import { useCurrentRole } from './currentRole';
import { useToasts } from './toasts';

function renderMe(requests = newRequests()) {
  return renderHook(() => useMe(), { wrapper: ({ children }) => withRequests(children, requests) });
}

it('shows an accepted change to the user at once and makes no user of a guest', () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, learner);

  showAtOnce(requests, { statisticsConsent: true });
  const shown = requests.getQueryData(ME_KEY);
  requests.setQueryData(ME_KEY, null);
  showAtOnce(requests, { statisticsConsent: true });

  expect(shown).toEqual({ ...learner, statisticsConsent: true });
  expect(requests.getQueryData(ME_KEY)).toBeNull();
});

it('gives the user the server names', async () => {
  server.use(signedInAs(teacher));
  const { result } = renderMe();

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toEqual(teacher);
});

it('takes the answer 401 for "nobody has signed in", not for a failure', async () => {
  server.use(nobodySignedIn);
  const { result } = renderMe();

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toBeNull();
});

it('tells a guest nothing about a session', async () => {
  server.use(nobodySignedIn);
  const { result } = renderMe();

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(useToasts.getState().toasts).toEqual([]);
});

it('tells a user that the session has ended when the server stops knowing the user', async () => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const { result } = renderMe(requests);
  await waitFor(() => expect(result.current.data).toEqual(teacher));
  server.use(nobodySignedIn);

  await requests.refetchQueries({ queryKey: ['me'] });

  await waitFor(() => expect(result.current.data).toBeNull());
  expect(useToasts.getState().toasts).toMatchObject([
    { message: 'errors.unexpected', refusal: { code: 'auth.unauthenticated', waitSeconds: null } },
  ]);
});

it('does not let an answer that was asked before the end of the session bring the user back', async () => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const { result } = renderMe(requests);
  await waitFor(() => expect(result.current.data).toEqual(teacher));
  let sendTheLateAnswer = () => {};
  const untilTheSessionHasEnded = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = false;
  server.use(
    http.get(ME_PATH, async () => {
      asked = true;
      await untilTheSessionHasEnded;
      return HttpResponse.json(teacher);
    }),
  );
  const lateAnswer = requests.refetchQueries({ queryKey: ['me'] });
  await waitFor(() => expect(asked).toBe(true));

  forgetTheUser(requests);
  sendTheLateAnswer();
  await lateAnswer;

  await waitFor(() => expect(requests.isFetching()).toBe(0));
  expect(requests.getQueryData(['me'])).toBeNull();
  await waitFor(() => expect(result.current.data).toBeNull());
});

it('neither tells nor asks again when a question that was withdrawn is answered 401 after the user has signed in again', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  let sendTheLateAnswer = () => {};
  const untilTheUserHasSignedInAgain = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = 0;
  server.use(
    http.get(ME_PATH, async () => {
      asked += 1;
      await untilTheUserHasSignedInAgain;
      return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
  );
  // The test keeps the question itself, so it knows the moment the question has dealt with its answer.
  let theQuestion: Promise<unknown> = Promise.resolve();
  const withdrawn = requests.fetchQuery({
    queryKey: ME_KEY,
    queryFn: (context) => (theQuestion = fetchMe(context)),
  });
  await waitFor(() => expect(asked).toBe(1));
  forgetTheUser(requests);
  await withdrawn;
  useToasts.setState({ toasts: [] });
  requests.setQueryData(ME_KEY, teacher);

  sendTheLateAnswer();
  await expect(theQuestion).rejects.toBeInstanceOf(AnswerOfAnEarlierSession);

  expect(asked).toBe(1);
  expect(useToasts.getState().toasts).toEqual([]);
  expect(requests.getQueryData(ME_KEY)).toEqual(teacher);
});

it('asks again when the answer "who am I" comes after the user has changed, and takes 401 then for nobody', async () => {
  const requests = newRequests();
  let sendTheLateAnswer = () => {};
  const untilTheUserHasChanged = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = 0;
  server.use(
    http.get(ME_PATH, async () => {
      asked += 1;
      if (asked === 1) {
        await untilTheUserHasChanged;
        return HttpResponse.json(teacher);
      }
      return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
  );
  const question = requests.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe });
  await waitFor(() => expect(asked).toBe(1));

  startAnotherSession();
  sendTheLateAnswer();

  await expect(question).resolves.toBeNull();
  expect(useToasts.getState().toasts).toEqual([]);
});

it('asks again when the answer "who am I" comes after the user has changed in this tab', async () => {
  const requests = newRequests();
  let sendTheLateAnswer = () => {};
  const untilTheUserHasChanged = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = 0;
  server.use(
    http.get(ME_PATH, async () => {
      asked += 1;
      if (asked === 1) {
        await untilTheUserHasChanged;
        return HttpResponse.json(teacher);
      }
      return HttpResponse.json(learner);
    }),
  );
  const question = requests.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe });
  await waitFor(() => expect(asked).toBe(1));

  startAnotherSession();
  sendTheLateAnswer();

  await expect(question).resolves.toEqual(learner);
  expect(asked).toBe(2);
});

it('forgets a request whose key only starts with "me": its answer does not reach the next user', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  let sendTheAnswer: (answer: string) => void = () => {};
  const untilAnswered = new Promise<string>((resolve) => {
    sendTheAnswer = resolve;
  });
  const preferences = requests.fetchQuery({
    queryKey: ['me', 'preferences'],
    queryFn: () => untilAnswered,
  });

  forgetTheUser(requests);
  sendTheAnswer('the preferences of the teacher');

  await expect(preferences).rejects.toBeDefined();
  expect(requests.getQueryData(['me', 'preferences'])).toBeUndefined();
});

it('leaves the list of languages on its way alone when it forgets the user', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  let sendTheAnswer: (answer: string) => void = () => {};
  const untilAnswered = new Promise<string>((resolve) => {
    sendTheAnswer = resolve;
  });
  const list = requests.fetchQuery({ queryKey: ['languages'], queryFn: () => untilAnswered });

  forgetTheUser(requests);
  sendTheAnswer('the list');

  await expect(list).resolves.toBe('the list');
  expect(requests.getQueryData(['languages'])).toBe('the list');
});

it('forgets a user once: the message about the session is shown one time', () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);

  forgetTheUser(requests);
  forgetTheUser(requests);

  expect(requests.getQueryData(['me'])).toBeNull();
  expect(useToasts.getState().toasts).toHaveLength(1);
});

it('reports another refusal as a failure', async () => {
  server.use(
    http.get(ME_PATH, () => HttpResponse.json(problem(403, 'auth.forbidden'), { status: 403 })),
  );
  const { result } = renderMe();

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toMatchObject({ status: 403 });
});

it('reports a failure that is not an answer of the server as it is', async () => {
  server.use(http.get(ME_PATH, () => new HttpResponse('not JSON')));
  const { result } = renderMe();

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toBeInstanceOf(SyntaxError);
});

it('keeps the user in the store of requests under the name "me" and asks the server once', async () => {
  let asked = 0;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(learner);
    }),
  );
  const requests = newRequests();
  const first = renderMe(requests);
  await waitFor(() => expect(first.result.current.isSuccess).toBe(true));

  const second = renderMe(requests);

  expect(second.result.current.data).toEqual(learner);
  expect(requests.getQueryData(['me'])).toEqual(learner);
  expect(asked).toBe(1);
});

it.each([
  ['a teacher', teacher, ['teacher']],
  ['a learner', learner, ['learner']],
  ['a user with both roles', teacherAndLearner, ['teacher', 'learner']],
  ['roles in another order', { ...teacher, roles: ['learner', 'teacher'] }, ['teacher', 'learner']],
  [
    'a role the application does not know',
    { ...teacher, roles: ['auditor', 'learner'] },
    ['learner'],
  ],
])('reads the roles of %s', (_, user, roles) => {
  const read = rolesOf(user);

  expect(read).toEqual(roles);
});

it('forgets at the end of the session what was received for the user and keeps the list of languages', () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  requests.setQueryData(['languages'], [{ code: 'en', name: 'English' }]);
  requests.setQueryData(['groups'], ['a group of the teacher']);
  requests.setQueryData(['groups', 7], { name: 'B1 evening' });

  forgetTheUser(requests);

  expect(requests.getQueryData(['groups'])).toBeUndefined();
  expect(requests.getQueryData(['groups', 7])).toBeUndefined();
  expect(requests.getQueryData(['languages'])).toEqual([{ code: 'en', name: 'English' }]);
  expect(requests.getQueryData(['me'])).toBeNull();
});

it('tells nothing about the session when the user signs out', () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  requests.setQueryData(['groups'], ['a group of the teacher']);

  forgetTheUser(requests, { tellThatTheSessionEnded: false });

  expect(requests.getQueryData(['me'])).toBeNull();
  expect(requests.getQueryData(['groups'])).toBeUndefined();
  expect(useToasts.getState().toasts).toEqual([]);
});

it('forgets what was received for the user when the server stops knowing the user', async () => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const { result } = renderMe(requests);
  await waitFor(() => expect(result.current.data).toEqual(teacher));
  requests.setQueryData(['groups'], ['a group of the teacher']);
  requests.setQueryData(['languages'], [{ code: 'en', name: 'English' }]);
  server.use(nobodySignedIn);

  await requests.refetchQueries({ queryKey: ['me'] });

  await waitFor(() => expect(result.current.data).toBeNull());
  expect(requests.getQueryData(['groups'])).toBeUndefined();
  expect(requests.getQueryData(['languages'])).toEqual([{ code: 'en', name: 'English' }]);
});

it('keeps nothing a form has sent, a password too, once the user is forgotten', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const signIn = requests.getMutationCache().build(requests, {
    mutationFn: (form: { email: string; password: string }) => Promise.resolve(form),
  });
  await signIn.execute({ email: 'teacher@example.com', password: 'a long secret password' });
  requests.getMutationCache().build(requests, { mutationFn: () => Promise.resolve() });

  forgetTheUser(requests, { tellThatTheSessionEnded: false });

  expect(requests.getMutationCache().getAll()).toEqual([]);
});

it('keeps an action on its way until it ends', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  let end = () => {};
  const action = requests.getMutationCache().build(requests, {
    mutationFn: () => new Promise<void>((resolve) => (end = resolve)),
  });
  const ending = action.execute(undefined);
  await waitFor(() => expect(action.state.status).toBe('pending'));

  forgetTheUser(requests);

  expect(requests.getMutationCache().getAll()).toEqual([action]);
  end();
  await ending;
});

it('forgets what was sent when the server stops knowing the user', async () => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const { result } = renderMe(requests);
  await waitFor(() => expect(result.current.data).toEqual(teacher));
  await requests
    .getMutationCache()
    .build(requests, { mutationFn: (email: string) => Promise.resolve(email) })
    .execute('teacher@example.com');
  server.use(nobodySignedIn);

  await requests.refetchQueries({ queryKey: ['me'] });

  await waitFor(() => expect(result.current.data).toBeNull());
  expect(requests.getMutationCache().getAll()).toEqual([]);
});

describe('after a sign-in or a sign-out in another tab', () => {
  it('forgets the user, asks anew and keeps the new user and the list of languages', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    requests.setQueryData(['groups'], ['a group of the teacher']);
    requests.setQueryData(['languages'], [{ code: 'en', name: 'English' }]);
    server.use(signedInAs(learner));

    await theUserHasChanged(requests);

    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
    expect(requests.getQueryData(['groups'])).toBeUndefined();
    expect(requests.getQueryData(['languages'])).toEqual([{ code: 'en', name: 'English' }]);
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('tells a user who was signed in that the session has ended when nobody is signed in now', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    server.use(nobodySignedIn);

    await theUserHasChanged(requests);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(useToasts.getState().toasts).toMatchObject([
      {
        message: 'errors.unexpected',
        refusal: { code: 'auth.unauthenticated', waitSeconds: null },
      },
    ]);
  });

  it('tells a guest nothing', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, null);
    server.use(nobodySignedIn);

    await theUserHasChanged(requests);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('does not use the answer to another request asked before the change', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    let letItGo = () => {};
    const untilTheChange = new Promise<void>((resolve) => {
      letItGo = resolve;
    });
    let asked = false;
    server.use(
      signedInAs(learner),
      http.put('/api/v1/users/me/statistics-consent', async () => {
        asked = true;
        await untilTheChange;
        return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    document.cookie = 'XSRF-TOKEN=token';
    const earlier = request('/api/v1/users/me/statistics-consent', { method: 'PUT' }).catch(
      (error: unknown) => error,
    );
    await waitFor(() => expect(asked).toBe(true));

    await theUserHasChanged(requests);
    letItGo();

    await expect(earlier).resolves.toBeInstanceOf(AnswerOfAnEarlierSession);
  });

  it('does not use an answer asked before the change', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    let sendTheLateAnswer = () => {};
    const untilTheChange = new Promise<void>((resolve) => {
      sendTheLateAnswer = resolve;
    });
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await untilTheChange;
          return HttpResponse.json(teacher);
        }
        return HttpResponse.json(learner);
      }),
    );
    const late = requests
      .fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 })
      .catch(() => undefined);
    await waitFor(() => expect(asked).toBe(1));

    const asking = theUserHasChanged(requests);
    sendTheLateAnswer();
    await asking;
    await late;

    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  });
});

it('leaves a failure of the new question to the frame and tells nothing about the session', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  server.use(
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
  );

  await expect(theUserHasChanged(requests)).resolves.toBeUndefined();

  expect(requests.getQueryState(ME_KEY)?.status).toBe('error');
  expect(useToasts.getState().toasts).toEqual([]);
});

describe('asking "who am I" anew after a change', () => {
  it('does not take an answer already on its way, asked before the change', async () => {
    let letTheOldAnswerGo = () => {};
    const untilTheChange = new Promise<void>((resolve) => {
      letTheOldAnswerGo = resolve;
    });
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await untilTheChange;
          return HttpResponse.json(teacher);
        }
        return HttpResponse.json({ ...teacher, displayName: 'Zoe' });
      }),
    );
    const requests = newRequests();
    const old = requests
      .fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 })
      .catch(() => undefined);
    await waitFor(() => expect(asked).toBe(1));

    const fresh = await askWhoAmIAnew(requests);
    letTheOldAnswerGo();
    await old;

    expect(fresh).toMatchObject({ displayName: 'Zoe' });
    expect(requests.getQueryData(ME_KEY)).toMatchObject({ displayName: 'Zoe' });
  });

  it('gives a change whose question the next change has withdrawn the answer of the next one, without withdrawing it in turn', async () => {
    let asked = 0;
    let letThemGo = () => {};
    const untilLetGo = new Promise<void>((resolve) => {
      letThemGo = resolve;
    });
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        const answer = asked;
        await untilLetGo;
        return HttpResponse.json({ ...teacher, displayName: `Answer ${answer}` });
      }),
    );
    const requests = newRequests();
    const first = askWhoAmIAnew(requests);
    await waitFor(() => expect(asked).toBe(1));

    const second = askWhoAmIAnew(requests);
    await waitFor(() => expect(asked).toBe(2));
    letThemGo();
    const answers = await Promise.all([first, second]);

    expect(answers).toMatchObject([{ displayName: 'Answer 2' }, { displayName: 'Answer 2' }]);
    expect(asked).toBe(2);
  });

  it('withdraws only the question "who am I", not a request of another page on its way', async () => {
    let sendTheList: (list: string) => void = () => {};
    const untilSent = new Promise<string>((resolve) => {
      sendTheList = resolve;
    });
    server.use(signedInAs(teacher));
    const requests = newRequests();
    const list = requests.fetchQuery({ queryKey: ['languages'], queryFn: () => untilSent });

    await askWhoAmIAnew(requests);
    sendTheList('the list');

    await expect(list).resolves.toBe('the list');
  });

  it('passes a failure of the question on', async () => {
    silenceTheErrorLog();
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      ),
    );

    await expect(askWhoAmIAnew(newRequests())).rejects.toMatchObject({ status: 503 });
  });

  it('keeps a change done and leaves a failure of the question to the frame', async () => {
    silenceTheErrorLog();
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);

    await expect(showTheChange(requests)).resolves.toBeUndefined();

    expect(requests.getQueryState(ME_KEY)?.status).toBe('error');
  });

  it('gives the answer after a change', async () => {
    server.use(signedInAs(learner));

    await expect(showTheChange(newRequests())).resolves.toEqual(learner);
  });
});

it('keeps what a guest has received when the server answers a guest that nobody has signed in', async () => {
  server.use(nobodySignedIn);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, null);
  requests.setQueryData(['countries'], ['a country']);

  await requests.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 });

  expect(requests.getQueryData(['countries'])).toEqual(['a country']);
  expect(useToasts.getState().toasts).toEqual([]);
});

it('withdraws only the question "who am I" when it asks whether the tab is still signed in', async () => {
  let sendTheList: (list: string) => void = () => {};
  const untilSent = new Promise<string>((resolve) => {
    sendTheList = resolve;
  });
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const list = requests.fetchQuery({ queryKey: ['languages'], queryFn: () => untilSent });

  await expect(askWhetherStillSignedIn(requests)).resolves.toEqual(teacher);
  sendTheList('the list');

  await expect(list).resolves.toBe('the list');
  expect(requests.getQueryData(ME_KEY)).toEqual(teacher);
});

it('takes away the message about the end of the session when someone has signed in, and keeps the other messages', async () => {
  const { show } = useToasts.getState();
  show('errors.unexpected', { code: 'auth.unauthenticated', waitSeconds: null });
  show('errors.unexpected', { code: 'common.internal-error', waitSeconds: null });
  show('errors.network');
  server.use(signedInAs(teacher));
  const requests = newRequests();

  await askWhoAmIAnew(requests);

  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'error', refusal: { code: 'common.internal-error' } },
    { kind: 'error', message: 'errors.network' },
  ]);
});

it('keeps the message about the end of the session while nobody is signed in', async () => {
  useToasts
    .getState()
    .show('errors.unexpected', { code: 'auth.unauthenticated', waitSeconds: null });
  server.use(nobodySignedIn);
  const requests = newRequests();

  await askWhoAmIAnew(requests);

  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'error', refusal: { code: 'auth.unauthenticated' } },
  ]);
});

describe('after a sign-in or a sign-out in another tab, with a page open', () => {
  function anOpenPage(requests = newRequests()) {
    const page = renderMe(requests);
    return { page, requests };
  }

  function theServerCountsWhoAmI(...answers: (() => Response)[]) {
    let asked = 0;
    server.use(
      http.get(ME_PATH, () => {
        const answer = answers[Math.min(asked, answers.length - 1)];
        asked += 1;
        return answer();
      }),
    );
    return { asked: () => asked };
  }

  it('asks "who am I" once and keeps the answer', async () => {
    const me = theServerCountsWhoAmI(() => HttpResponse.json(teacher));
    const { page, requests } = anOpenPage();
    await waitFor(() => expect(page.result.current.data).toEqual(teacher));
    const before = me.asked();
    const after = theServerCountsWhoAmI(
      () => HttpResponse.json(learner),
      () => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    );

    await theUserHasChanged(requests);

    expect(before).toBe(1);
    expect(after.asked()).toBe(1);
    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
    await waitFor(() => expect(page.result.current.data).toEqual(learner));
    expect(after.asked()).toBe(1);
  });

  it('tells the end of the session once when nobody is signed in now', async () => {
    server.use(signedInAs(teacher));
    const { page, requests } = anOpenPage();
    await waitFor(() => expect(page.result.current.data).toEqual(teacher));
    const after = theServerCountsWhoAmI(() =>
      HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    );

    await theUserHasChanged(requests);

    expect(after.asked()).toBe(1);
    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(useToasts.getState().toasts).toHaveLength(1);
  });

  it('leaves a real failure to the page, which can ask again', async () => {
    server.use(signedInAs(teacher));
    const requests = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { page } = anOpenPage(requests);
    await waitFor(() => expect(page.result.current.data).toEqual(teacher));
    const after = theServerCountsWhoAmI(
      () => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      () => HttpResponse.json(learner),
    );

    await theUserHasChanged(requests);
    expect(after.asked()).toBe(1);
    await waitFor(() => expect(page.result.current.isError).toBe(true));
    await act(() => page.result.current.refetch());

    // The hook of the page takes the new answer at its next render, which a slow machine makes later.
    await waitFor(() => expect(page.result.current.data).toEqual(learner));
    expect(after.asked()).toBe(2);
  });
});

it.each([
  ['asked anew after a change', (requests: QueryClient) => askWhoAmIAnew(requests)],
  ['asked after another tab', (requests: QueryClient) => theUserHasChanged(requests)],
])('marks "who am I" %s as a failure the page shows', async (_, ask) => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);

  await ask(requests);

  expect(requests.getQueryCache().find({ queryKey: ME_KEY })?.meta).toEqual({
    failureShownByThePage: true,
  });
});

it('asks "who am I" after another tab also when nothing has been asked yet', async () => {
  server.use(signedInAs(learner));
  const requests = newRequests();

  await theUserHasChanged(requests);

  expect(requests.getQueryData(ME_KEY)).toEqual(learner);
});

describe('whether the last answer "who am I" names nobody', () => {
  it('is so only for an answer that has come and names nobody', () => {
    const requests = newRequests();
    expect(nobodyIsKnown(requests)).toBe(false);

    requests.setQueryData(ME_KEY, teacher);
    expect(nobodyIsKnown(requests)).toBe(false);

    requests.setQueryData(ME_KEY, null);
    expect(nobodyIsKnown(requests)).toBe(true);
  });

  it('is not so after a failure, though the answer before it named nobody', async () => {
    silenceTheErrorLog();
    const requests = newRequests();
    requests.setQueryData(ME_KEY, null);
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      ),
    );

    await askWhoAmIAnew(requests).catch(() => undefined);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(nobodyIsKnown(requests)).toBe(false);
  });
});

it('forgets the messages of the user before when the user changes', async () => {
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  useToasts.getState().showDone('profile:saved.name');

  await theUserHasChanged(requests);

  expect(useToasts.getState().toasts).toEqual([]);
});

it('tells the end of the session after the messages before it are forgotten', () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  useToasts.getState().showDone('profile:saved.name');

  forgetTheUser(requests);

  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'error', refusal: { code: 'auth.unauthenticated' } },
  ]);
});

it('says nothing of an ended session when asked not to, after a change to nobody', async () => {
  server.use(nobodySignedIn);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);

  await theUserHasChanged(requests, { tellTheEnd: false });

  expect(useToasts.getState().toasts).toEqual([]);
});

describe('an answer "who am I" that names another user than the one shown', () => {
  it('forgets the user before and opens the page anew before the new user is shown', async () => {
    server.use(signedInAs({ ...learner, email: 'bob@example.com' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    requests.setQueryData(['learning-links'], ['a link of Anna']);
    const changes = renderHook(() => useChangesOfTheUser());
    const before = changes.result.current;
    const owner = currentSession();

    const now = await askWhoAmIAnew(requests);

    expect(now?.email).toBe('bob@example.com');
    expect(requests.getQueryData(['learning-links'])).toBeUndefined();
    expect(changes.result.current).toBe(before + 1);
    expect(currentSession()).not.toBe(owner);
  });

  it('takes the own address just corrected for the same user', async () => {
    server.use(signedInAs({ ...learner, email: 'anna.new@example.com' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    requests.setQueryData(['learning-links'], ['a link of Anna']);
    const owner = currentSession();

    noteTheCorrection({ address: 'anna.new@example.com', state: 'accepted' });
    await askWhoAmIAnew(requests);

    expect(requests.getQueryData(['learning-links'])).toEqual(['a link of Anna']);
    expect(currentSession()).toBe(owner);
  });

  it('takes the own address typed with capitals and spaces as the server keeps it', async () => {
    server.use(signedInAs({ ...learner, email: 'anna.new@example.com' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    const owner = currentSession();

    noteTheCorrection({ address: ' Anna.New@Example.com ', state: 'accepted' });
    await askWhoAmIAnew(requests);

    expect(currentSession()).toBe(owner);
  });

  describe('knows the same user by the corrected address', () => {
    const FIRST = 'first@example.com';
    const SECOND = 'second@example.com';
    const at = (email: string) => ({ ...learner, email });
    const same = (email: string) => isTheSameUser(at('anna@example.com'), at(email));
    const note = (address: string, ...states: Correction['state'][]) =>
      states.forEach((state) => noteTheCorrection({ address, state }));

    it('from the sending on, beside the one accepted before', () => {
      note(FIRST, 'sent', 'accepted');
      note(SECOND, 'sent');

      expect([same('anna@example.com'), same(FIRST), same(SECOND)]).toEqual([true, true, true]);
    });

    it('not after it has failed', () => {
      note(FIRST, 'sent', 'accepted');
      note(SECOND, 'sent', 'failed');

      expect([same(FIRST), same(SECOND)]).toEqual([true, false]);
    });

    it('not when it is given up for a later one', () => {
      note(FIRST, 'sent', 'accepted');
      note(SECOND, 'sent', 'accepted');

      expect([same(FIRST), same(SECOND)]).toEqual([false, true]);
    });

    it('while it is on its way in one tab and another tab has another one accepted', () => {
      note(FIRST, 'sent');
      note(SECOND, 'sent', 'accepted');

      expect([same(FIRST), same(SECOND)]).toEqual([true, true]);
    });

    it('when it was sent later and accepted earlier than another one', () => {
      note(FIRST, 'sent');
      note(SECOND, 'sent', 'accepted');
      note(FIRST, 'accepted');

      expect(same(SECOND)).toBe(true);
    });

    it('once accepted, also when it is sent once more and fails', () => {
      note(FIRST, 'sent', 'accepted', 'sent', 'failed');

      expect(same(FIRST)).toBe(true);
    });
  });

  it('keeps the corrected address expected when its question is withdrawn or fails', async () => {
    silenceTheErrorLog();
    let fails = true;
    server.use(
      http.get(ME_PATH, () =>
        fails
          ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
          : HttpResponse.json({ ...learner, email: 'anna.new@example.com' }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    const owner = currentSession();
    noteTheCorrection({ address: 'anna.new@example.com', state: 'accepted' });

    await showTheChange(requests);
    fails = false;
    const withdrawn = showTheChange(requests);
    await askWhoAmIAnew(requests);
    await withdrawn;

    expect(requests.getQueryData<MeResponse>(ME_KEY)?.email).toBe('anna.new@example.com');
    expect(currentSession()).toBe(owner);
  });

  it('waits for the corrected address: an answer with the old one changes nothing and keeps the wait', async () => {
    let email = 'anna@example.com';
    server.use(http.get(ME_PATH, () => HttpResponse.json({ ...learner, email })));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    const owner = currentSession();

    noteTheCorrection({ address: 'anna.new@example.com', state: 'accepted' });
    await askWhoAmIAnew(requests);
    email = 'anna.new@example.com';
    await askWhoAmIAnew(requests);

    expect(currentSession()).toBe(owner);
  });

  it('forgets the expected address with the user', async () => {
    server.use(signedInAs({ ...learner, email: 'anna.new@example.com' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    noteTheCorrection({ address: 'anna.new@example.com', state: 'accepted' });
    forgetTheUser(requests, { tellThatTheSessionEnded: false });
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    const owner = currentSession();

    await askWhoAmIAnew(requests);

    expect(currentSession()).not.toBe(owner);
  });

  it('is no change for a guest: the user who signs in is shown', async () => {
    server.use(signedInAs(learner));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, null);
    requests.setQueryData(['countries'], ['a country']);
    const owner = currentSession();

    await askWhoAmIAnew(requests);

    expect(requests.getQueryData(['countries'])).toEqual(['a country']);
    expect(currentSession()).toBe(owner);
  });

  it('takes the answer after a new password by a link for another user too', async () => {
    server.use(signedInAs({ ...learner, email: 'bob@example.com' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, email: 'anna@example.com' });
    requests.setQueryData(['learning-links'], ['a link of Anna']);

    await askWhetherStillSignedIn(requests);

    expect(requests.getQueryData(['learning-links'])).toBeUndefined();
    expect(requests.getQueryData<MeResponse>(ME_KEY)?.email).toBe('bob@example.com');
  });
});

describe('an answer "who am I" no longer waited for', () => {
  it('ends no session when it names nobody', async () => {
    const late = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await late.held();
        return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    let theQuestion: Promise<unknown> = Promise.resolve();
    const withdrawn = requests
      .fetchQuery({
        queryKey: ME_KEY,
        queryFn: (context) => (theQuestion = fetchMe(context)),
        staleTime: 0,
      })
      .catch(() => undefined);
    await waitFor(() => expect(late.asked()).toBe(1));
    const owner = currentSession();

    await requests.cancelQueries({ queryKey: ME_KEY });
    await withdrawn;
    late.letItGo();

    await expect(theQuestion).rejects.toMatchObject({ status: 401 });
    expect(currentSession()).toBe(owner);
    expect(useToasts.getState().toasts).toEqual([]);
    expect(requests.getQueryData(ME_KEY)).toEqual(teacher);
  });

  it('forgets nobody when it names another user', async () => {
    const late = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await late.held();
        return HttpResponse.json({ ...teacher, email: 'bob@example.com' });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    requests.setQueryData(['learning-links'], ['a link']);
    let theQuestion: Promise<unknown> = Promise.resolve();
    const withdrawn = requests
      .fetchQuery({
        queryKey: ME_KEY,
        queryFn: (context) => (theQuestion = fetchMe(context)),
        staleTime: 0,
      })
      .catch(() => undefined);
    await waitFor(() => expect(late.asked()).toBe(1));

    await requests.cancelQueries({ queryKey: ME_KEY });
    await withdrawn;
    late.letItGo();

    await expect(theQuestion).resolves.toMatchObject({ email: 'bob@example.com' });
    expect(requests.getQueryData(['learning-links'])).toEqual(['a link']);
  });
});

describe('the answer after a new password set by a link', () => {
  it('does not replace a later answer "who am I"', async () => {
    const late = anAnswerHeldBack();
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await late.held();
          return HttpResponse.json({ ...learner, displayName: 'Anna' });
        }
        return HttpResponse.json({ ...learner, displayName: 'Annastasia' });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...learner, displayName: 'Anna' });
    const checked = askWhetherStillSignedIn(requests);
    await waitFor(() => expect(late.asked()).toBe(1));
    await askWhoAmIAnew(requests);

    late.letItGo();

    await expect(checked).resolves.toMatchObject({ displayName: 'Anna' });
    expect(requests.getQueryData<MeResponse>(ME_KEY)?.displayName).toBe('Annastasia');
  });

  describe('failed', () => {
    // The check fails late: what a question asked after it has been told by then is the newer answer.
    async function theCheckFailingAfter(
      askLater: (requests: ReturnType<typeof newRequests>) => Promise<unknown>,
      later: () => Response = () => HttpResponse.json({ ...learner, displayName: 'Annastasia' }),
    ) {
      silenceTheErrorLog();
      const late = anAnswerHeldBack();
      let asked = 0;
      server.use(
        http.get(ME_PATH, async () => {
          asked += 1;
          if (asked > 1) {
            return later();
          }
          await late.held();
          return HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 });
        }),
      );
      const requests = newRequests();
      requests.setQueryData(ME_KEY, learner);
      const checked = askWhetherStillSignedIn(requests);
      await waitFor(() => expect(late.asked()).toBe(1));
      await askLater(requests).catch(() => undefined);
      late.letItGo();
      return checked;
    }

    it.each([
      ['a change of another tab', takeTheChangeOfAnotherTab],
      ['a change of this tab', askWhoAmIAnew],
    ])('takes the later answer, asked after %s, for its own', async (_, askLater) => {
      await expect(theCheckFailingAfter(askLater)).resolves.toMatchObject({
        displayName: 'Annastasia',
      });
    });

    it('knows nothing when the later question has failed too', async () => {
      await expect(
        theCheckFailingAfter(takeTheChangeOfAnotherTab, () =>
          HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 }),
        ),
      ).resolves.toBeUndefined();
    });

    it('knows nothing when no question was asked after it, only before', async () => {
      server.use(signedInAs(learner));
      await askWhoAmIAnew(newRequests());

      await expect(theCheckFailingAfter(() => Promise.resolve())).resolves.toBeUndefined();
    });

    it.each([
      [
        'another user is there now',
        () => HttpResponse.json({ ...learner, email: 'b@example.com' }),
      ],
      [
        'nobody is signed in now',
        () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
      ],
    ])('knows nothing of its own session when %s', async (_, later) => {
      await expect(theCheckFailingAfter(takeTheChangeOfAnotherTab, later)).resolves.toBeUndefined();
    });

    it('knows nothing once the session named by the later answer has ended', async () => {
      await expect(
        theCheckFailingAfter(async (requests) => {
          await takeTheChangeOfAnotherTab(requests);
          startAnotherSession();
        }),
      ).resolves.toBeUndefined();
    });
  });

  describe('naming nobody after a later question', () => {
    async function anEarlierAnswerNamingNobody() {
      const late = anAnswerHeldBack();
      const later = anAnswerHeldBack();
      let asked = 0;
      server.use(
        http.get(ME_PATH, async () => {
          asked += 1;
          if (asked === 1) {
            await late.held();
            return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
          }
          await later.held();
          return HttpResponse.json(learner);
        }),
      );
      const requests = newRequests();
      requests.setQueryData(ME_KEY, learner);
      const checked = askWhetherStillSignedIn(requests);
      await waitFor(() => expect(late.asked()).toBe(1));
      const askedLater = askWhoAmIAnew(requests);
      await waitFor(() => expect(later.asked()).toBe(1));
      return { late, later, checked, askedLater, requests };
    }

    it('gives way to the user the later answer has named', async () => {
      const { late, later, checked, askedLater, requests } = await anEarlierAnswerNamingNobody();
      later.letItGo();
      await askedLater;

      late.letItGo();

      await expect(checked).resolves.toEqual(learner);
      expect(requests.getQueryData(ME_KEY)).toEqual(learner);
    });

    it('knows nothing while the later answer is on its way', async () => {
      const { late, later, checked, askedLater, requests } = await anEarlierAnswerNamingNobody();

      late.letItGo();

      await expect(checked).resolves.toBeUndefined();
      later.letItGo();
      await askedLater;
      expect(requests.getQueryData(ME_KEY)).toEqual(learner);
    });
  });

  it('does not take its own answer after a later check, also when a question was asked between the two', async () => {
    const first = anAnswerHeldBack();
    const between = anAnswerHeldBack();
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await first.held();
          return HttpResponse.json({ ...learner, displayName: 'Anna before' });
        }
        if (asked === 2) {
          await between.held();
        }
        return HttpResponse.json({ ...learner, displayName: 'Anna now' });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    const earlier = askWhetherStillSignedIn(requests);
    await waitFor(() => expect(first.asked()).toBe(1));
    void requests
      .fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 })
      .catch(() => undefined);
    await waitFor(() => expect(between.asked()).toBe(1));
    await askWhetherStillSignedIn(requests);

    first.letItGo();
    await earlier;
    between.letItGo();

    expect(requests.getQueryData<MeResponse>(ME_KEY)?.displayName).toBe('Anna now');
  });

  it('says nothing when the answer fails', async () => {
    silenceTheErrorLog();
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);

    await expect(askWhetherStillSignedIn(requests)).resolves.toBeUndefined();
    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  });
});

it('keeps the message that there is no connection when the user changes while the browser is offline', async () => {
  server.use(nobodySignedIn);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  onlineManager.setOnline(false);
  useToasts.getState().show('errors.network');
  useToasts.getState().showDone('profile:saved.name');

  void theUserHasChanged(requests);

  expect(useToasts.getState().toasts).toEqual([
    expect.objectContaining({ kind: 'error', message: 'errors.network' }),
  ]);
  onlineManager.setOnline(true);
  await waitFor(() => expect(requests.getQueryData(ME_KEY)).toBeNull());
});

describe('a change of the own data in another tab', () => {
  it('shows a failure of the server when nothing about the user is known yet', async () => {
    let questions = 0;
    server.use(
      http.get(ME_PATH, () => {
        questions += 1;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    const requests = newRequests();
    const { result } = renderHook(() => useMe(), {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => takeTheChangeOfAnotherTab(requests));

    await waitFor(() => expect(result.current.isError).toBe(true));
    // The failure is of the question asked after the news, not only of the first one of the page.
    expect(questions).toBe(2);
  });

  it('is shown here without a new start of the page', async () => {
    server.use(signedInAs({ ...learner, displayName: 'Nina' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    requests.setQueryData(['groups'], ['a group']);
    const session = currentSession();

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData<MeResponse>(ME_KEY)?.displayName).toBe('Nina');
    expect(requests.getQueryData(['groups'])).toEqual(['a group']);
    expect(currentSession()).toBe(session);
  });

  it('asks nothing for a guest', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, null);

    // No answer is prepared: a question would fail the test.
    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
  });

  it('leaves the user as known when the answer fails, and shows no failure', async () => {
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryState(ME_KEY)).toMatchObject({ status: 'success', data: learner });
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('after which nobody is signed in ends the session here with a message', async () => {
    server.use(nobodySignedIn);
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(useToasts.getState().toasts).toMatchObject([
      { refusal: { code: 'auth.unauthenticated' } },
    ]);
  });

  it('is not asked about while the user is signing out: the session may be over by then', async () => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    askOnce('sign-out');

    // No answer is prepared: a question would fail the test.
    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  });

  it('is asked about while the own address is on its way, with the channel that tells the address', async () => {
    server.use(signedInAs({ ...learner, displayName: 'Nina' }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    askOnce('email');

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData<MeResponse>(ME_KEY)?.displayName).toBe('Nina');
  });

  it('tells no end of a session that a new password may have ended', async () => {
    let fails = true;
    server.use(
      http.get(ME_PATH, () =>
        fails
          ? HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 })
          : HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    await askWhetherStillSignedIn(requests);
    fails = false;

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData(ME_KEY)).toBeNull();
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it.each([
    ['this tab asks beside the screen', askWhetherStillSignedIn],
    ['Try again asks in place of the page', askWhoAmIAnew],
  ])('is asked for in the other tabs too when %s and the session proves over', async (_, ask) => {
    const tab = anotherTab();
    let fails = true;
    server.use(
      http.get(ME_PATH, () =>
        fails
          ? HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 })
          : HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    await askWhetherStillSignedIn(requests);
    fails = false;

    await ask(requests);

    await waitFor(() => expect(tab.heard).toEqual(['profile-changed']));
    tab.close();
  });

  it('replaces the first answer asked before it', async () => {
    const early = anAnswerHeldBack();
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await early.held();
          return HttpResponse.json({ ...learner, statisticsConsentQuestionPending: true });
        }
        return HttpResponse.json(learner);
      }),
    );
    const requests = newRequests();
    const { result } = renderMe(requests);
    await waitFor(() => expect(early.asked()).toBe(1));

    await act(() => takeTheChangeOfAnotherTab(requests));
    early.letItGo();

    await waitFor(() => expect(result.current.data).toEqual(learner));
  });

  it('asks anew when the last answer here has failed', async () => {
    let fails = true;
    server.use(
      http.get(ME_PATH, () =>
        fails
          ? HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 })
          : HttpResponse.json(learner),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    const { result } = renderMe(requests);
    await act(() => showTheChange(requests));
    await waitFor(() => expect(result.current.isError).toBe(true));
    fails = false;

    await act(() => takeTheChangeOfAnotherTab(requests));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('is missed when the answer fails, until an answer comes', async () => {
    let fails = true;
    server.use(
      http.get(ME_PATH, () =>
        fails
          ? HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 })
          : HttpResponse.json(learner),
      ),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    // A change missed in the session of another test says nothing of this one.
    startAnotherSession();
    expect(hasMissedAChange()).toBe(false);

    await takeTheChangeOfAnotherTab(requests);
    expect(hasMissedAChange()).toBe(true);

    fails = false;
    await askWhoAmIAnew(requests);
    expect(hasMissedAChange()).toBe(false);
  });

  it('waits for the answer to the own address when no channel tells the address', async () => {
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    const requests = newRequests();
    requests.setQueryData(ME_KEY, learner);
    askOnce('email');

    // No answer is prepared: a question would fail the test.
    await takeTheChangeOfAnotherTab(requests);

    expect(hasMissedAChange()).toBe(true);
    vi.restoreAllMocks();
  });

  it('is asked for also when nothing is known yet', async () => {
    server.use(signedInAs(learner));
    const requests = newRequests();

    await takeTheChangeOfAnotherTab(requests);

    expect(requests.getQueryData(ME_KEY)).toEqual(learner);
  });
});

it('tells the page of a new password that the user is still signed in once an answer names the user', async () => {
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(ME_KEY, learner);
  const link = ofTheLink('password-reset', 'a-link-with-a-late-answer');
  askOnce(link);
  endTheLink(link, numberOf(link), null);
  const { result } = renderHook(() =>
    useResultOfTheLink('password-reset', 'a-link-with-a-late-answer'),
  );
  expect(result.current?.signedIn).toBeNull();

  await act(() => askWhoAmIAnew(requests));

  expect(result.current?.signedIn).toBe(true);
});

describe('the section another tab has remembered on the device since', () => {
  const HERE = { role: 'teacher', section: '/profile' };
  const THERE = { role: 'learner', section: '/today' };

  function anotherTabHasOpenedToday() {
    localStorage.setItem('ilp.role', 'learner');
    localStorage.setItem('ilp.section', '/today');
  }

  it.each([
    ['somebody is named where nobody was', null, askWhoAmIAnew],
    ['nothing was known yet', undefined, askWhoAmIAnew],
    ['another user is named', teacher, askWhoAmIAnew],
    ['another user is named by a quiet check', teacher, askWhetherStillSignedIn],
  ] as const)('is taken when %s', async (_, known, ask) => {
    server.use(signedInAs(teacherAndLearner));
    startAnotherSession();
    const requests = newRequests();
    requests.setQueryData(ME_KEY, known);
    useCurrentRole.setState({ role: 'teacher', section: '/profile' });
    anotherTabHasOpenedToday();

    await ask(requests);

    expect(useCurrentRole.getState()).toMatchObject(THERE);
  });

  it('is left alone while the same user goes on', async () => {
    server.use(signedInAs(teacherAndLearner));
    startAnotherSession();
    const requests = newRequests();
    await askWhoAmIAnew(requests);
    useCurrentRole.setState({ role: 'teacher', section: '/profile' });
    anotherTabHasOpenedToday();

    await askWhoAmIAnew(requests);

    expect(useCurrentRole.getState()).toMatchObject(HERE);
  });

  it('is taken at the message of a sign-in there, before the answer names the user', async () => {
    const late = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await late.held();
        return HttpResponse.json(teacherAndLearner);
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, null);
    useCurrentRole.setState({ role: 'learner', section: '/profile' });
    anotherTabHasOpenedToday();
    const changed = theUserHasChanged(requests);
    localStorage.setItem('ilp.role', 'teacher');
    localStorage.setItem('ilp.section', '/lessons');

    late.letItGo();
    await changed;

    expect(useCurrentRole.getState()).toMatchObject(THERE);
  });
});

describe('the pause of the letter to confirm the address', () => {
  const tooMany = { code: 'auth.too-many-attempts', waitSeconds: 600 };

  async function readsTheProfileWith(email: string) {
    server.use(signedInAs({ ...teacher, email }));
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    rememberThePause('confirmation-letter', tooMany);
    const { result } = renderHook(() => useShownRefusal('confirmation-letter'));
    expect(result.current.waiting).toBe(true);
    await act(async () => {
      await askWhoAmIAnew(requests);
    });
    return result;
  }

  it('is forgotten once the profile names the corrected address before the correction is answered', async () => {
    noteTheCorrection({ address: 'new@example.com', state: 'sent' });

    const pause = await readsTheProfileWith('new@example.com');

    expect(pause.current.waiting).toBe(false);
  });

  it('stays when it is of the corrected address itself, asked for after the accepted correction', async () => {
    noteTheCorrection({ address: 'new@example.com', state: 'accepted' });

    const pause = await readsTheProfileWith('new@example.com');

    expect(pause.current.waiting).toBe(true);
  });

  it('stays when an earlier correction is answered after the screen shows a later one', async () => {
    const requests = newRequests();
    noteTheCorrection({ address: 'first@example.com', state: 'sent' });
    noteTheCorrection({ address: 'second@example.com', state: 'accepted' });
    requests.setQueryData(ME_KEY, { ...teacher, email: 'second@example.com' });
    rememberThePause('confirmation-letter', tooMany);
    const { result } = renderHook(() => useShownRefusal('confirmation-letter'));

    noteTheCorrection({ address: 'first@example.com', state: 'accepted' });
    act(() => forgetThePauseOfTheAddressBefore(requests, 'first@example.com'));
    expect(result.current.waiting).toBe(true);

    noteTheCorrection({ address: ' Third@example.com', state: 'accepted' });
    act(() => forgetThePauseOfTheAddressBefore(requests, ' Third@example.com'));
    expect(result.current.waiting).toBe(false);
  });

  it('goes with the later address when the user comes back to the one before it, and not at its late answer', () => {
    const requests = newRequests();
    const { result } = renderHook(() => useShownRefusal('confirmation-letter'));
    noteTheCorrection({ address: 'first@example.com', state: 'accepted' });
    noteTheCorrection({ address: 'second@example.com', state: 'sent' });
    requests.setQueryData(ME_KEY, { ...teacher, email: 'second@example.com' });
    act(() => rememberThePause('confirmation-letter', tooMany));

    noteTheCorrection({ address: 'first@example.com', state: 'sent' });
    noteTheCorrection({ address: 'first@example.com', state: 'accepted' });
    act(() => forgetThePauseOfTheAddressBefore(requests, 'first@example.com'));
    expect(result.current.waiting).toBe(false);

    requests.setQueryData(ME_KEY, { ...teacher, email: 'first@example.com' });
    act(() => rememberThePause('confirmation-letter', tooMany));
    noteTheCorrection({ address: 'second@example.com', state: 'accepted' });
    act(() => forgetThePauseOfTheAddressBefore(requests, 'second@example.com'));
    expect(result.current.waiting).toBe(true);
  });

  it('stays while the address is the same', async () => {
    const pause = await readsTheProfileWith(teacher.email);

    expect(pause.current.waiting).toBe(true);
  });
});
