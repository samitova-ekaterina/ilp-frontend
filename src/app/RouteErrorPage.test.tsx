import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, expect, it } from 'vitest';
import { ApiError } from '../shared/services/request';
import { silenceTheErrorLog } from '../shared/testing/log';
import { RouteErrorPage } from './RouteErrorPage';

function renderPageThatFailsWith(error: unknown) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        loader: () => {
          throw error;
        },
        Component: () => null,
        ErrorBoundary: RouteErrorPage,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  silenceTheErrorLog();
});

it('says that there is no access when the server refuses with 403', async () => {
  renderPageThatFailsWith(new ApiError(403, null));

  const message = await screen.findByRole('alert');

  expect(message).toHaveTextContent(/^No access$/);
});

it('says that nothing is found when the server answers 404', async () => {
  renderPageThatFailsWith(new ApiError(404, null));

  const message = await screen.findByRole('alert');

  expect(message).toHaveTextContent(/^Nothing found$/);
});

it('says that nothing is found when the list of pages itself answers 404', async () => {
  renderPageThatFailsWith(new Response(null, { status: 404 }));

  const message = await screen.findByRole('alert');

  expect(message).toHaveTextContent(/^Nothing found$/);
});

it.each([
  ['the server fails', new ApiError(500, null)],
  ['the code of the page fails', new Error('The page broke.')],
  ['something that is not an error is thrown', 'a text'],
])('says that the page did not open and advises to reload it when %s', async (_, error) => {
  renderPageThatFailsWith(error);

  const message = await screen.findByRole('alert');

  expect(message).toHaveTextContent('This page failed to open');
  expect(message).toHaveTextContent('Reload the page.');
});
