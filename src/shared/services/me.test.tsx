import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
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
import { fetchMe, forgetTheUser, ME_KEY, rolesOf, useMe } from './me';
import { useToasts } from './toasts';

function renderMe(requests = newRequests()) {
  return renderHook(() => useMe(), { wrapper: ({ children }) => withRequests(children, requests) });
}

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
  expect(result.current.data).toBeNull();
});

it('tells nothing when a question that was withdrawn is answered 401 after the user has signed in again', async () => {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  let sendTheLateAnswer = () => {};
  const untilTheUserHasSignedInAgain = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = false;
  server.use(
    http.get(ME_PATH, async () => {
      asked = true;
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
  await waitFor(() => expect(asked).toBe(true));
  forgetTheUser(requests);
  await withdrawn;
  useToasts.setState({ toasts: [] });
  requests.setQueryData(ME_KEY, teacher);

  sendTheLateAnswer();
  await expect(theQuestion).rejects.toMatchObject({ status: 401 });

  expect(useToasts.getState().toasts).toEqual([]);
  expect(requests.getQueryData(ME_KEY)).toEqual(teacher);
});

it('leaves the other requests that are on their way alone when it forgets the user', async () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  let sendTheAnswer: (answer: string) => void = () => {};
  const untilAnswered = new Promise<string>((resolve) => {
    sendTheAnswer = resolve;
  });
  const other = requests.fetchQuery({
    queryKey: ['me', 'preferences'],
    queryFn: () => untilAnswered,
  });

  forgetTheUser(requests);
  sendTheAnswer('the answer');

  await expect(other).resolves.toBe('the answer');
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
