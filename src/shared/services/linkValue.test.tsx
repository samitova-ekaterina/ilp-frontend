import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useLayoutEffect } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { openAnotherLetter } from '../testing/letter';
import { askOnce, ofTheLink } from './actions';
import { leadsToAnotherLink, takeTheLinksOfTheLetters, useLetterLink } from './linkValue';
import { hearOfEveryLeaving } from './owner';

function ShowTheValue() {
  const { id, value } = useLetterLink();
  return (
    <main id="content">
      <p>{value ?? 'no value'}</p>
      <output>{id ?? 'no name'}</output>
    </main>
  );
}

const nameOfTheLink = () => screen.getByRole('status').textContent;

const theEntry = () => ({
  address: window.location.pathname + window.location.search + window.location.hash,
  state: (window.history.state as { usr?: unknown }).usr,
});

const routers: { dispose: () => void }[] = [];

afterEach(() => {
  cleanup();
  routers.splice(0).forEach((router) => router.dispose());
});

// The tab as it starts at the address: the links are taken first, then the router is made.
function theTabStartsAt(
  address: string,
  state: unknown = null,
  beforeTheSignIn = () => Promise.resolve(null),
) {
  window.history.pushState(state, '', address);
  takeTheLinksOfTheLetters([['password-reset', '/password-reset']]);
  const router = createBrowserRouter([
    { path: '/password-reset', Component: ShowTheValue },
    { path: '/sign-in', loader: beforeTheSignIn, Component: () => <h1>Sign in</h1> },
  ]);
  routers.push(router);
  return router;
}

function openAt(address: string, state?: unknown) {
  const router = theTabStartsAt(address, state);
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return router;
}

// The browser goes through its history later than it is asked to.
async function goes(steps: number, then: () => void) {
  act(() => window.history.go(steps));
  await waitFor(then);
}

it('takes the value out of the address before the page is drawn, and keeps the rest of the address', async () => {
  const router = theTabStartsAt('/password-reset?lang=en#value-from-a-letter');

  expect(theEntry().address).toBe('/password-reset?lang=en');
  expect(router.state.location.hash).toBe('');
  render(<RouterProvider router={router} />);
  expect(await screen.findByText('value-from-a-letter')).toBeVisible();
});

it('takes it out also of an address the router reads as the one of the page', () => {
  theTabStartsAt('/%70assword-Reset/#value-from-a-letter');

  expect(theEntry().address).toBe('/%70assword-Reset/');
});

it('writes into the entry of the history only a name of the link', async () => {
  openAt('/password-reset#value-from-a-letter');
  await screen.findByText('value-from-a-letter');

  expect(nameOfTheLink()).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(theEntry().state).toEqual({ letterLink: nameOfTheLink() });
  expect(JSON.stringify(window.history.state)).not.toContain('value-from-a-letter');
});

it('leaves the address of another page as it is', () => {
  theTabStartsAt('/sign-in#something');

  expect(theEntry()).toEqual({ address: '/sign-in#something', state: undefined });
});

it('goes back to an earlier link by its name, without its value, and forward to the later one', async () => {
  openAt('/password-reset#first');
  await screen.findByText('first');
  const first = nameOfTheLink();
  act(() => openAnotherLetter('/password-reset#second'));
  await screen.findByText('second');
  const second = nameOfTheLink();
  expect(second).not.toBe(first);

  await goes(-1, () => expect(nameOfTheLink()).toBe(first));
  expect(screen.getByText('no value')).toBeVisible();

  await goes(1, () => expect(nameOfTheLink()).toBe(second));
  expect(screen.getByText('no value')).toBeVisible();
});

it('takes the same link opened once more for the link already open', async () => {
  openAt('/password-reset#first');
  await screen.findByText('first');
  const name = nameOfTheLink();

  act(() => openAnotherLetter('/password-reset#first'));

  expect(theEntry()).toEqual({ address: '/password-reset', state: { letterLink: name } });
  expect(screen.getByText('first')).toBeVisible();
  expect(nameOfTheLink()).toBe(name);
});

it('gives the same letter a new name once its page has been left', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');
  const name = nameOfTheLink();
  await act(() => router.navigate('/sign-in'));

  act(() => openAnotherLetter('/password-reset#first'));

  expect(await screen.findByText('first')).toBeVisible();
  expect(nameOfTheLink()).not.toBe(name);
});

it('brings the value back to the page of a link whose action is on its way when its letter is opened again', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');
  const name = nameOfTheLink();
  askOnce(ofTheLink('password-reset', name), 'first');
  await act(() => router.navigate('/sign-in'));
  await goes(-1, () => expect(nameOfTheLink()).toBe(name));
  expect(screen.getByText('no value')).toBeVisible();

  act(() => openAnotherLetter('/password-reset#first'));

  expect(await screen.findByText('first')).toBeVisible();
  expect(nameOfTheLink()).toBe(name);
});

it('keeps the value until a page takes it, and gives it to one page only', async () => {
  const router = theTabStartsAt('/password-reset#first');
  // The page could not be shown: its texts, its code or the user were not loaded.
  const { unmount } = render(<p>This page failed to open</p>);
  expect(theEntry().address).toBe('/password-reset');
  unmount();

  const page = render(<RouterProvider router={router} />);
  expect(await screen.findByText('first')).toBeVisible();
  page.unmount();

  render(<RouterProvider router={router} />);
  expect(await screen.findByText('no value')).toBeVisible();
});

it('keeps one name for the same letter opened again before a page has taken it', async () => {
  const router = theTabStartsAt('/password-reset#first');
  const { state } = theEntry();

  openAnotherLetter('/password-reset#first');

  expect(theEntry()).toEqual({ address: '/password-reset', state });
  render(<RouterProvider router={router} />);
  expect(await screen.findByText('first')).toBeVisible();
});

it('gives the value to the page also when a place on it was chosen before it was drawn', async () => {
  const router = theTabStartsAt('/password-reset#first');
  const { state } = theEntry();
  act(() => openAnotherLetter('/password-reset#content'));

  render(<RouterProvider router={router} />);

  expect(await screen.findByText('first')).toBeVisible();
  await waitFor(() => expect(theEntry()).toEqual({ address: '/password-reset#content', state }));
});

it('gives a place to the link it was pressed in, also when an earlier one is still drawn or the page is away', async () => {
  openAt('/password-reset#first');
  await screen.findByText('first');
  const { state: first } = theEntry();

  // Both in one moment, before the page has drawn the second link.
  openAnotherLetter('/password-reset#second');
  const { state: second } = theEntry();
  openAnotherLetter('/password-reset#content');
  expect(second).not.toEqual(first);
  expect(theEntry()).toEqual({ address: '/password-reset#content', state: second });
  await screen.findByText('second');

  // Away for a moment, as while the user is asked for anew.
  cleanup();
  openAnotherLetter('/password-reset#content');
  expect(theEntry()).toEqual({ address: '/password-reset#content', state: second });
});

describe('a page chosen before the one of the letter was drawn', () => {
  // "Skip to content" and a link pressed while the texts of the page are on their way.
  async function anotherPageIsChosen() {
    let theSignInHasCome = () => {};
    const coming = new Promise<null>((resolve) => {
      theSignInHasCome = () => resolve(null);
    });
    const router = theTabStartsAt('/password-reset#value-from-a-letter', null, () => coming);
    const forget = hearOfEveryLeaving(router);
    onTestFinished(forget);
    openAnotherLetter('/password-reset#content');
    void router.navigate('/sign-in');
    render(<RouterProvider router={router} />);
    await screen.findByText('value-from-a-letter');
    return { theSignInHasCome };
  }

  it('opens, and the page of the letter does not bring the user back', async () => {
    const { theSignInHasCome } = await anotherPageIsChosen();

    act(theSignInHasCome);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  it('leaves the entry the name of its link: Back leads to the same link', async () => {
    const { theSignInHasCome } = await anotherPageIsChosen();
    const name = nameOfTheLink();
    act(theSignInHasCome);
    await screen.findByRole('heading', { name: 'Sign in' });

    await goes(-1, () => expect(nameOfTheLink()).toBe(name));

    expect(theEntry()).toEqual({ address: '/password-reset#content', state: { letterLink: name } });
    expect(screen.getByText('no value')).toBeVisible();
  });
});

it('does not give the value that waits for its page to an entry without a link', async () => {
  const router = theTabStartsAt('/password-reset#first');
  await act(() => router.navigate('/password-reset'));

  render(<RouterProvider router={router} />);

  expect(await screen.findByText('no value')).toBeVisible();
  expect(nameOfTheLink()).toBe('no name');
});

it('takes a letter opened in the very moment the page of another one is drawn', async () => {
  let opened = false;
  // Drawn, and the page has not taken its own value over yet.
  function InThisMoment() {
    useLayoutEffect(() => {
      if (!opened) {
        opened = true;
        openAnotherLetter('/password-reset#second');
      }
    }, []);
    return <ShowTheValue />;
  }
  theTabStartsAt('/password-reset#first').dispose();
  const router = createBrowserRouter([{ path: '/password-reset', Component: InThisMoment }]);
  routers.push(router);

  render(<RouterProvider router={router} />);

  expect(await screen.findByText('second')).toBeVisible();
});

it('has neither value nor name in an entry opened without a link after one with it', async () => {
  const router = openAt('/password-reset#first');
  await screen.findByText('first');

  await act(() => router.navigate('/password-reset'));

  expect(await screen.findByText('no value')).toBeVisible();
  expect(nameOfTheLink()).toBe('no name');
});

it.each([['a word'], [{ letterLink: 42 }], [null]])(
  'reads no name from another state of the entry: %j',
  async (usr) => {
    openAt('/password-reset', { usr });

    expect(await screen.findByText('no name')).toBeVisible();
    expect(theEntry()).toEqual({ address: '/password-reset', state: usr });
  },
);

it('has no value when nothing stands after #', async () => {
  openAt('/password-reset#');

  expect(await screen.findByText('no value')).toBeVisible();
  expect(nameOfTheLink()).toBe('no name');
});

it('takes no value from a place on the page, as the link "Skip to content", and leaves it in the address', async () => {
  const router = openAt('/password-reset#kept');
  await screen.findByText('kept');
  const name = nameOfTheLink();

  act(() => openAnotherLetter('/password-reset#content'));

  await waitFor(() =>
    expect(theEntry()).toEqual({ address: '/password-reset#content', state: { letterLink: name } }),
  );
  expect(router.state.location.hash).toBe('#content');
  // The press alone has given the entry its name: nothing goes over a page the user chooses at once after it.
  expect(router.state.historyAction).toBe('POP');
  expect(screen.getByText('kept')).toBeVisible();
  // The place belongs to its link: from a later link the way back to it does not take the later one along.
  act(() => openAnotherLetter('/password-reset#second'));
  await screen.findByText('second');
  await goes(-1, () => expect(nameOfTheLink()).toBe(name));
  expect(screen.getByText('no value')).toBeVisible();
});

it('takes no value from a place on the page also when the tab starts at it', async () => {
  // A tab of its own knows nothing of the entry open before.
  openAnotherLetter('/');
  openAt('/password-reset#content');

  expect(await screen.findByText('no value')).toBeVisible();
  expect(theEntry()).toEqual({ address: '/password-reset#content', state: undefined });
});

describe('the way from a link of a letter', () => {
  it.each([
    ['the entry of the same link', { letterLink: 'the-link' }, false],
    ['the entry of another link', { letterLink: 'another' }, true],
    ['an entry without a link', null, true],
  ])('to %s', (_, state, leads) => {
    expect(leadsToAnotherLink({ state }, 'the-link')).toBe(leads);
  });
});
