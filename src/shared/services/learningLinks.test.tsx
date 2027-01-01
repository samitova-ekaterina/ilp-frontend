import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import type { LearningLinkResponse, MeResponse } from '../models/api';
import { newRequests, withRequests } from '../testing/render';
import { learner, server, signedInAs, teacher, teacherAndLearner } from '../testing/server';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import {
  hasTeacher,
  LEARNING_LINKS_KEY,
  mayLearnAlone,
  takeTheChangeOfTheLinks,
  useLearningLinks,
} from './learningLinks';
import { request } from './request';

const LINKS_PATH = '/api/v1/learning-links';

const own: LearningLinkResponse = {
  id: 'own',
  kind: 'self_directed',
  groups: [],
  startedAt: '2026-12-01T10:00:00Z',
  studyLanguage: 'en',
  teacherName: null,
};

const withTeacher: LearningLinkResponse = {
  ...own,
  id: 'with-teacher',
  kind: 'with_teacher',
  teacherName: 'Anna Kowalska',
};

function renderLinks(user: MeResponse, requests = newRequests()) {
  server.use(signedInAs(user));
  return renderHook(() => useLearningLinks(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
}

it.each([
  ['no link', [], false],
  ['only a link of the own learning', [own], false],
  ['only a link with a teacher', [withTeacher], true],
  ['both kinds of link', [own, withTeacher], true],
])('tells whether a learner with %s has a teacher', (_, links, expected) => {
  const result = hasTeacher(links);

  expect(result).toBe(expected);
});

it.each([
  ['no link', [], true],
  ['only a link of the own learning', [own], true],
  ['only a link with a teacher', [withTeacher], false],
  ['both kinds of link', [withTeacher, own], true],
])('tells whether a learner with %s may learn alone', (_, links, expected) => {
  expect(mayLearnAlone(links)).toBe(expected);
});

it.each([
  ['a learner', learner],
  ['a user with both roles', teacherAndLearner],
])('gives %s the links the server has sent, under the name "learning-links"', async (_, user) => {
  server.use(http.get(LINKS_PATH, () => HttpResponse.json([withTeacher])));
  const requests = newRequests();
  const { result } = renderLinks(user, requests);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toEqual([withTeacher]);
  expect(requests.getQueryData(LEARNING_LINKS_KEY)).toEqual([withTeacher]);
  expect(LEARNING_LINKS_KEY).toEqual(['learning-links']);
});

it('does not ask the server for the links of a teacher', async () => {
  let asked = false;
  server.use(
    http.get(LINKS_PATH, () => {
      asked = true;
      return HttpResponse.json([]);
    }),
  );
  const requests = newRequests();
  const { result } = renderLinks(teacher, requests);

  // The answer "who am I" must have reached the hook before the test looks: no request before it proves nothing.
  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(teacher));
  await act(() => Promise.resolve());

  expect(asked).toBe(false);
  expect(result.current.fetchStatus).toBe('idle');
});

it('marks the request as one whose failure the page shows itself', async () => {
  server.use(http.get(LINKS_PATH, () => HttpResponse.json([])));
  const requests = newRequests();
  const { result } = renderLinks(learner, requests);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(requests.getQueryCache().find({ queryKey: LEARNING_LINKS_KEY })?.meta).toEqual({
    failureShownByThePage: true,
  });
});

it('reports a failure of the server as a state and does not break the page', async () => {
  server.use(http.get(LINKS_PATH, () => new HttpResponse(null, { status: 500 })));
  const { result } = renderLinks(learner);

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toMatchObject({ status: 500 });
});

it('does not keep the first list when it was written before a group was left in another tab', async () => {
  const before = anAnswerHeldBack();
  let asked = 0;
  server.use(
    http.get(LINKS_PATH, async () => {
      asked += 1;
      if (asked > 1) {
        return HttpResponse.json([own]);
      }
      await before.held();
      return HttpResponse.json([own, withTeacher]);
    }),
  );
  const requests = newRequests();
  const { result } = renderLinks(learner, requests);
  await waitFor(() => expect(before.asked()).toBe(1));

  const taken = act(() => takeTheChangeOfTheLinks(requests));
  await waitFor(() => expect(result.current.data).toEqual([own]));
  before.letItGo();
  await taken;

  expect(result.current.data).toEqual([own]);
  expect(asked).toBe(2);
});

it('leaves the other requests of the page alone when a group was left in another tab', async () => {
  const other = anAnswerHeldBack();
  server.use(
    http.get(LINKS_PATH, () => HttpResponse.json([own])),
    http.get('/api/v1/languages', async () => {
      await other.held();
      return HttpResponse.json(['a language']);
    }),
  );
  const requests = newRequests();
  const languages = requests.fetchQuery({
    queryKey: ['languages'],
    queryFn: () => request('/api/v1/languages'),
  });
  await waitFor(() => expect(other.asked()).toBe(1));

  await takeTheChangeOfTheLinks(requests);
  other.letItGo();

  await expect(languages).resolves.toEqual(['a language']);
});
