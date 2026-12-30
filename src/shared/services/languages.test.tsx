import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { LANGUAGES_PATH, problem, server } from '../testing/server';
import { newRequests, withRequests } from '../testing/render';
import { languageName, useLanguages } from './languages';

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

it('reports a failure of the server as a state and does not break the page', async () => {
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(404, 'not-found'), { status: 404 })),
  );
  const { result } = renderLanguages();

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(result.current.error).toMatchObject({ status: 404 });
});

it.each([
  ['a page that shows the failure in its own place', { failureShownByThePage: true }, true],
  ['any other page', {}, false],
])(
  'marks the request of %s for the common handler of failures',
  async (_, options, shownByThePage) => {
    const requests = newRequests();
    const { result } = renderHook(() => useLanguages(options), {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(requests.getQueryCache().find({ queryKey: ['languages'] })?.meta).toEqual({
      failureShownByThePage: shownByThePage,
    });
  },
);

it.each([
  ['en', 'English', 'en', 'English'],
  ['en', 'English', 'ru', 'Английский'],
  ['lt', 'Lithuanian', 'ru', 'Литовский'],
  // A code the browser has no name for: better the name of the server than the bare code.
  ['qaa', 'A language of the server', 'ru', 'A language of the server'],
])('names the language %s (%s) on a screen in "%s" as %s', (code, name, screen, shown) => {
  expect(languageName({ code, name }, screen)).toBe(shown);
});
