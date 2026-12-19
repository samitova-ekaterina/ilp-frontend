import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it } from 'vitest';
import { useLinkValue } from './linkValue';

function ShowTheValue() {
  const value = useLinkValue();
  return <p>{value ?? 'no value'}</p>;
}

function openAt(address: string) {
  const router = createMemoryRouter([{ path: '/password-reset', Component: ShowTheValue }], {
    initialEntries: [address],
  });
  render(<RouterProvider router={router} />);
  return router;
}

it('reads the value of a link and takes it out of the address at once, keeping the rest', async () => {
  const router = openAt('/password-reset?lang=en#value-from-a-letter');

  expect(await screen.findByText('value-from-a-letter')).toBeVisible();
  expect(router.state.location.hash).toBe('');
  expect(router.state.location.search).toBe('?lang=en');
  expect(router.state.historyAction).toBe('REPLACE');
});

it('keeps the value after it has left the address', async () => {
  const router = openAt('/password-reset#kept');
  await screen.findByText('kept');

  await router.navigate('/password-reset?again=1', { replace: true });

  expect(await screen.findByText('kept')).toBeVisible();
});

it('has no value and changes no address when the address has no #', async () => {
  const router = openAt('/password-reset');

  expect(await screen.findByText('no value')).toBeVisible();
  expect(router.state.historyAction).toBe('POP');
});

it('has no value when nothing stands after #', async () => {
  openAt('/password-reset#');

  expect(await screen.findByText('no value')).toBeVisible();
});

it('takes the value of a second link opened in the same tab and takes it out of the address too', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');

  await router.navigate('/password-reset#second');

  expect(await screen.findByText('second')).toBeVisible();
  await waitFor(() => expect(router.state.location.hash).toBe(''));
});

it('takes no value from a place on the page, as the link "Skip to content", and leaves it in the address', async () => {
  const router = createMemoryRouter(
    [
      {
        path: '/password-reset',
        Component: () => (
          <main id="content">
            <ShowTheValue />
          </main>
        ),
      },
    ],
    { initialEntries: ['/password-reset#kept'] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByText('kept');

  await act(() => router.navigate('/password-reset#content'));

  expect(screen.getByText('kept')).toBeVisible();
  expect(router.state.location.hash).toBe('#content');
});
