import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { MeResponse } from '../models/api';
import { withRequests } from './render';
import { server, signedInAs } from './server';

// A page with the page behind its Back, where the user returns after a save, signed in as the given user.
// A path with a parameter is opened at an address that gives it.
export function openPageAt(
  path: string,
  Page: ComponentType,
  user: MeResponse,
  back: string,
  { at = path }: { at?: string } = {},
) {
  server.use(signedInAs(user));
  const router = createMemoryRouter(
    [
      { path, Component: Page },
      { path: back, Component: () => <h1>The page behind Back</h1> },
    ],
    { initialEntries: [at] },
  );
  render(withRequests(<RouterProvider router={router} />));
  return router;
}
