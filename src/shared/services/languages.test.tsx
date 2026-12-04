import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { LANGUAGES_PATH, problem, server } from '../testing/server';
import { newRequests, withRequests } from '../testing/render';
import { useLanguages } from './languages';

function renderLanguages() {
  return renderHook(() => useLanguages(), { wrapper: ({ children }) => withRequests(children) });
}

it('gives the languages the server has sent', async () => {
  const { result } = renderLanguages();

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toEqual([
    { code: 'en', name: 'English' },
    { code: 'ru', name: 'Russian' },
  ]);
});

it('keeps the list in the store of requests under the name "languages"', async () => {
  const requests = newRequests();
  const { result } = renderHook(() => useLanguages(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(requests.getQueryData(['languages'])).toEqual(result.current.data);
});

it.each([
  ['its code', { name: 'English' }],
  ['its name', { code: 'en' }],
])('fails when the server sends a language without %s', async (_, language) => {
  server.use(http.get(LANGUAGES_PATH, () => HttpResponse.json([language])));
  const { result } = renderLanguages();

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toMatchObject({
    message: 'The server sent a language without its code or its name.',
  });
});

it('reports a failure of the server as a state and does not break the page', async () => {
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(404, 'not-found'), { status: 404 })),
  );
  const { result } = renderLanguages();

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toMatchObject({ status: 404 });
});
