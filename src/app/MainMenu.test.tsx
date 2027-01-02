import { act, render, screen, waitFor } from '@testing-library/react';
import type { MeResponse } from '../shared/models/api';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import { useCurrentRole } from '../shared/services/currentRole';
import { newRequests, withRequests } from '../shared/testing/render';
import {
  learner,
  nobodySignedIn,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../shared/testing/server';
import { MainMenu } from './MainMenu';

// The routes of the test name the role of a page the way the list of routes of the application does.
const ROUTES = [
  { path: 'lessons/*', handle: { role: 'teacher' } },
  { path: 'students/*', handle: { role: 'teacher' } },
  { path: 'today/*', handle: { role: 'learner' } },
  { path: '*' },
].map((route) => ({ ...route, Component: MainMenu }));

async function renderMenuAt(path: string, user: MeResponse = teacherAndLearner) {
  server.use(signedInAs(user));
  const router = createMemoryRouter(ROUTES, { initialEntries: [path] });
  render(withRequests(<RouterProvider router={router} />));
  await screen.findByRole('navigation');
  return router;
}

function addresses(): (string | null)[] {
  return screen.getAllByRole('link').map((link) => link.getAttribute('href'));
}

it('is a named list of sections without the name of the product', async () => {
  await renderMenuAt('/lessons');

  const menu = screen.getByRole('navigation', { name: 'Sections' });

  expect(menu).not.toHaveTextContent('ILP');
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
});

it('shows a teacher only the sections that work: the lessons, the library and the profile', async () => {
  await renderMenuAt('/lessons');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/lessons', '/library', '/profile']);
  expect(links[0]).toHaveAccessibleName('Lessons');
  expect(links[1]).toHaveAccessibleName('Library');
  expect(links[2]).toHaveAccessibleName('Profile');
});

it('shows a learner only the sections that work: today, the library and the profile', async () => {
  await renderMenuAt('/today');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/today', '/library', '/profile']);
  expect(links[0]).toHaveAccessibleName('Today');
});

it('marks the section the open page belongs to', async () => {
  await renderMenuAt('/lessons/5');

  const [lessons, , profile] = screen.getAllByRole('link');

  expect(lessons).toHaveAttribute('aria-current', 'page');
  expect(profile).not.toHaveAttribute('aria-current');
});

it('shows the sections of a teacher on a page both roles share on a new device', async () => {
  await renderMenuAt('/profile');

  expect(addresses()).toEqual(['/lessons', '/library', '/profile']);
});

it.each(['/library', '/LIBRARY', '/library/', '/%6Cibrary', '/library/upload'])(
  'marks the one section the page at %s belongs to, as the router opens it',
  async (address) => {
    await renderMenuAt(address);

    const marked = screen.getAllByRole('link').filter((link) => link.hasAttribute('aria-current'));

    expect(marked.map((link) => link.getAttribute('href'))).toEqual(['/library']);
    expect(marked[0]).toHaveAttribute('aria-current', 'page');
  },
);

it('keeps the sections of a learner when a learner opens a page both roles share', async () => {
  const router = await renderMenuAt('/today');

  await act(() => router.navigate('/profile'));

  expect(addresses()).toEqual(['/today', '/library', '/profile']);
});

it('makes the role of a page opened by an address the current role', async () => {
  useCurrentRole.setState({ role: 'teacher' });

  await renderMenuAt('/today/tasks/4');

  expect(addresses()).toEqual(['/today', '/library', '/profile']);
  expect(useCurrentRole.getState().role).toBe('learner');
});

it.each(['/today/tasks/4', '/TODAY', '/today/'])(
  'remembers on the device the current role and the section of %s, as the router opens it',
  async (address) => {
    await renderMenuAt(address);

    expect(localStorage.getItem('ilp.role')).toBe('learner');
    expect(localStorage.getItem('ilp.section')).toBe('/today');
  },
);

it('keeps the remembered section when the page is in no section of the menu', async () => {
  useCurrentRole.setState({ role: 'learner', section: '/profile' });

  await renderMenuAt('/students/7');

  expect(useCurrentRole.getState()).toMatchObject({ role: 'teacher', section: '/profile' });
});

it.each([
  ['a teacher', teacher, ['/lessons', '/library', '/profile']],
  ['a learner', learner, ['/today', '/library', '/profile']],
])('shows %s the sections of the only role on a page both roles share', async (_, user, own) => {
  useCurrentRole.setState({ role: user === teacher ? 'learner' : 'teacher' });

  await renderMenuAt('/profile', user);

  expect(addresses()).toEqual(own);
});

it('shows a learner the sections of a learner even on a page of a teacher', async () => {
  await renderMenuAt('/lessons', learner);

  expect(addresses()).toEqual(['/today', '/library', '/profile']);
});

it('shows no menu when nobody has signed in', async () => {
  server.use(nobodySignedIn);
  const router = createMemoryRouter(
    [{ path: '*', Component: () => [<MainMenu key="menu" />, <p key="page">The page</p>] }],
    { initialEntries: ['/library'] },
  );
  const requests = newRequests();

  render(withRequests(<RouterProvider router={router} />, requests));

  expect(await screen.findByText('The page')).toBeVisible();
  // The answer must have reached the menu before the test looks: no menu before it proves nothing.
  await waitFor(() => expect(requests.getQueryData(['me'])).toBeNull());
  await act(() => Promise.resolve());
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});
