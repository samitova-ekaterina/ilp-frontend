import { act, renderHook, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { beforeAll, expect, it } from 'vitest';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  learner,
  ME_PATH,
  problem,
  server,
  teacher,
} from '../../../shared/testing/server';
import { useLearningLinks } from '../../../shared/services/learningLinks';
import { useToasts } from '../../../shared/services/toasts';
import { useLeaveGroup, useStartRole } from './profile';

const MEMBERSHIP_PATH = '/api/v1/groups/:id/membership';

beforeAll(async () => {
  await i18n.loadNamespaces('profile');
});

function doneTexts(): string[] {
  return useToasts
    .getState()
    .toasts.flatMap((toast) => (toast.kind === 'done' ? [toast.text] : []));
}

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
    expect(doneTexts()).toEqual([done]);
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
  expect(doneTexts()).toEqual([]);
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
  expect(doneTexts()).toEqual(['You left the group.']);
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
  expect(doneTexts()).toEqual(['You left the group.']);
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
  expect(doneTexts()).toEqual([]);
});
