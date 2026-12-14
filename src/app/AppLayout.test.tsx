import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import { newRequests, withRequests } from '../shared/testing/render';
import { teacher } from '../shared/testing/server';
import { AppLayout } from './AppLayout';

it('tells that the page is loading while a person is taken from the sign-in page to the home page', async () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  let showTheHomePage = () => {};
  const codeOfTheHomePage = new Promise<void>((resolve) => {
    showTheHomePage = resolve;
  });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          { path: 'sign-in', handle: { guest: true }, Component: () => <h1>Sign in</h1> },
          {
            path: 'lessons',
            lazy: async () => {
              await codeOfTheHomePage;
              return { Component: () => <h1>Lessons</h1> };
            },
          },
        ],
      },
    ],
    { initialEntries: ['/sign-in'] },
  );

  render(withRequests(<RouterProvider router={router} />, requests));

  expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Loading...');
  expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  showTheHomePage();
  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});
