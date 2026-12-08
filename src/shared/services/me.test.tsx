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
