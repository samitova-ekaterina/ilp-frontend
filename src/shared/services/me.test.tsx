import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, onTestFinished, vi } from 'vitest';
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
import { forgetThePerson, rolesOf, useMe } from './me';
import { useToasts } from './toasts';

function renderMe(requests = newRequests()) {
  return renderHook(() => useMe(), { wrapper: ({ children }) => withRequests(children, requests) });
}

it('gives the person the server names', async () => {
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

it('tells a person that the session has ended when the server stops knowing the person', async () => {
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

it('does not let an answer that was asked before the end of the session bring the person back', async () => {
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

  forgetThePerson(requests);
  sendTheLateAnswer();
  await lateAnswer;

  await waitFor(() => expect(requests.isFetching()).toBe(0));
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(result.current.data).toBeNull();
});

it('tells nothing when a question that was withdrawn is answered 401 after the person has signed in again', async () => {
  server.use(signedInAs(teacher));
  const requests = newRequests();
  renderMe(requests);
  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(teacher));
  let sendTheLateAnswer = () => {};
  const untilThePersonHasSignedInAgain = new Promise<void>((resolve) => {
    sendTheLateAnswer = resolve;
  });
  let asked = false;
  server.use(
    http.get(ME_PATH, async () => {
      asked = true;
      await untilThePersonHasSignedInAgain;
      return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
  );
  void requests.refetchQueries({ queryKey: ['me'] });
  await waitFor(() => expect(asked).toBe(true));
  forgetThePerson(requests);
  useToasts.setState({ toasts: [] });
  requests.setQueryData(['me'], teacher);
  const readingOfAnAnswer = vi.spyOn(Response.prototype, 'json');
  onTestFinished(() => readingOfAnAnswer.mockRestore());
  // Only the reading of the answer "who am I" counts: another answer read at the same time is not waited for.
  const readingOfTheLateAnswer = () =>
    readingOfAnAnswer.mock.contexts.findIndex(
      (answer) => answer instanceof Response && answer.url.endsWith(ME_PATH),
    );

  sendTheLateAnswer();
  // The test goes on only when the late answer has been read to its end and all that follows the reading is done.
  await waitFor(() => expect(readingOfTheLateAnswer()).not.toBe(-1));
  await readingOfAnAnswer.mock.results[readingOfTheLateAnswer()].value;
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(useToasts.getState().toasts).toEqual([]);
  expect(requests.getQueryData(['me'])).toEqual(teacher);
});

it('leaves the other requests that are on their way alone when it forgets the person', async () => {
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

  forgetThePerson(requests);
  sendTheAnswer('the answer');

  await expect(other).resolves.toBe('the answer');
});

it('forgets a person once: the message about the session is shown one time', () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);

  forgetThePerson(requests);
  forgetThePerson(requests);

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

it('keeps the person in the store of requests under the name "me" and asks the server once', async () => {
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
  ['a person with both roles', teacherAndLearner, ['teacher', 'learner']],
  ['roles in another order', { ...teacher, roles: ['learner', 'teacher'] }, ['teacher', 'learner']],
  [
    'a role the application does not know',
    { ...teacher, roles: ['auditor', 'learner'] },
    ['learner'],
  ],
])('reads the roles of %s', (_, person, roles) => {
  const read = rolesOf(person);

  expect(read).toEqual(roles);
});
