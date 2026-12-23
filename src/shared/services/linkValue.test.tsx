import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { leadsToAnotherLink, useLetterLink } from './linkValue';

function ShowTheValue() {
  const { id, value } = useLetterLink();
  return (
    <>
      <p>{value ?? 'no value'}</p>
      <output>{id ?? 'no name'}</output>
    </>
  );
}

const nameOfTheLink = () => screen.getByRole('status').textContent;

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

it('writes into the entry of the history only a name of the link', async () => {
  const router = openAt('/password-reset#value-from-a-letter');
  await screen.findByText('value-from-a-letter');

  await waitFor(() => expect(router.state.location.hash).toBe(''));

  expect(nameOfTheLink()).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(router.state.location.state).toEqual({ letterLink: nameOfTheLink() });
  // Written once: the entry with its name is not written again.
  const { key } = router.state.location;
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(router.state.location.key).toBe(key);
});

it('goes back to an earlier link by its name, without its value, and forward to the later one', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  const first = nameOfTheLink();
  await act(() => router.navigate('/password-reset#second'));
  await screen.findByText('second');
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  const second = nameOfTheLink();
  expect(second).not.toBe(first);

  await act(() => router.navigate(-1));

  expect(await screen.findByText('no value')).toBeVisible();
  expect(nameOfTheLink()).toBe(first);
  await act(() => router.navigate(1));
  await waitFor(() => expect(nameOfTheLink()).toBe(second));
  expect(screen.getByText('no value')).toBeVisible();
});

it('takes the same link opened once more for the link already open', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  const name = nameOfTheLink();

  await act(() => router.navigate('/password-reset#first'));
  await waitFor(() => expect(router.state.location.hash).toBe(''));

  expect(screen.getByText('first')).toBeVisible();
  expect(nameOfTheLink()).toBe(name);
  expect(router.state.location.state).toEqual({ letterLink: name });
});

it('has neither value nor name in an entry opened without a link after one with it', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');
  await waitFor(() => expect(router.state.location.hash).toBe(''));

  await act(() => router.navigate('/password-reset'));

  expect(await screen.findByText('no value')).toBeVisible();
  expect(nameOfTheLink()).toBe('no name');
});

it.each([['a word'], [{ letterLink: 42 }], [null]])(
  'reads no name from another state of the entry: %j',
  async (state) => {
    const router = createMemoryRouter([{ path: '/password-reset', Component: ShowTheValue }], {
      initialEntries: [{ pathname: '/password-reset', state }],
    });
    render(<RouterProvider router={router} />);

    expect(await screen.findByText('no name')).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(router.state.historyAction).toBe('POP');
  },
);

it('has no value and changes no address when the address has no #', async () => {
  const router = openAt('/password-reset');

  expect(await screen.findByText('no value')).toBeVisible();
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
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
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  const name = nameOfTheLink();

  await act(() => router.navigate('/password-reset#content'));

  expect(screen.getByText('kept')).toBeVisible();
  expect(router.state.location.hash).toBe('#content');
  expect(router.state.location.state).toEqual({ letterLink: name });
  // The place belongs to its link: from a later link the way back to it does not take the later one along.
  await act(() => router.navigate('/password-reset#second'));
  await screen.findByText('second');
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  await act(() => router.navigate(-1));
  await waitFor(() => expect(nameOfTheLink()).toBe(name));
  expect(screen.getByText('no value')).toBeVisible();
});

describe('the way from a link of a letter', () => {
  const link = { id: 'the-link', value: 'its-value' };

  it.each([
    ['another letter', { hash: '#another-value', state: null }, true],
    ['the same letter opened once more', { hash: '#its-value', state: null }, false],
    ['the entry of the same link', { hash: '', state: { letterLink: 'the-link' } }, false],
    ['the entry of another link', { hash: '', state: { letterLink: 'another' } }, true],
    ['an entry without a link', { hash: '', state: null }, true],
    ['a place on the page', { hash: '#content', state: null }, false],
    [
      'a place on the page in the entry of another link',
      { hash: '#content', state: { letterLink: 'another' } },
      true,
    ],
  ])('to %s', (_, to, leads) => {
    render(<main id="content" />);

    const found = leadsToAnotherLink(to, link);

    expect(found).toBe(leads);
  });
});
