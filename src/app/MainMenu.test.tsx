import { act, render, screen } from '@testing-library/react';
import type { MeResponse } from '../shared/models/api';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, expect, it } from 'vitest';
import { withRequests } from '../shared/testing/render';
import {
  learner,
  nobodySignedIn,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../shared/testing/server';
import { MainMenu } from './MainMenu';
import { useMenuRole } from './menuRole';

// The routes of the test name the role of a page the way the list of routes of the application does.
const ROUTES = [
  { path: 'lessons/*', handle: { role: 'teacher' } },
  { path: 'students/*', handle: { role: 'teacher' } },
  { path: 'today/*', handle: { role: 'learner' } },
  { path: '*' },
].map((route) => ({ ...route, Component: MainMenu }));

async function renderMenuAt(path: string, person: MeResponse = teacherAndLearner) {
  server.use(signedInAs(person));
  const router = createMemoryRouter(ROUTES, { initialEntries: [path] });
  render(withRequests(<RouterProvider router={router} />));
  await screen.findByRole('navigation');
  return router;
}

function addresses(): (string | null)[] {
  return screen.getAllByRole('link').map((link) => link.getAttribute('href'));
}

beforeEach(() => {
  useMenuRole.setState({ role: 'teacher' });
});

it('is a named list of sections under the name of the product', async () => {
  await renderMenuAt('/lessons');

  const menu = screen.getByRole('navigation', { name: 'Sections' });

  expect(menu).toHaveTextContent('ILP');
  expect(screen.getAllByRole('listitem')).toHaveLength(4);
});

it('shows the sections of a teacher on a page of a teacher', async () => {
  await renderMenuAt('/students/7');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/lessons', '/students', '/library', '/profile']);
  expect(links[0]).toHaveTextContent('Lessons');
  expect(links[3]).toHaveTextContent('Profile and settings');
});

it('shows the sections of a learner on a page of a learner', async () => {
  await renderMenuAt('/today');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/today', '/library', '/level', '/profile']);
  expect(links[2]).toHaveTextContent('My level');
});

it('marks the section the open page belongs to', async () => {
  await renderMenuAt('/students/7');

  const [lessons, students] = screen.getAllByRole('link');

  expect(students).toHaveAttribute('aria-current', 'page');
  expect(lessons).not.toHaveAttribute('aria-current');
});

it('shows the sections of a teacher on a page both roles share when nothing was opened before', async () => {
  await renderMenuAt('/library');

  expect(addresses()).toEqual(['/lessons', '/students', '/library', '/profile']);
});

it('keeps the sections of a learner when a learner opens a page both roles share', async () => {
  const router = await renderMenuAt('/today');

  await act(() => router.navigate('/library'));

  expect(addresses()).toEqual(['/today', '/library', '/level', '/profile']);
});

it.each([
  ['a teacher', teacher, ['/lessons', '/students', '/library', '/profile']],
  ['a learner', learner, ['/today', '/library', '/level', '/profile']],
])('shows %s the sections of the only role on a page both roles share', async (_, person, own) => {
  useMenuRole.setState({ role: person === teacher ? 'learner' : 'teacher' });

  await renderMenuAt('/library', person);

  expect(addresses()).toEqual(own);
});

it('shows a learner the sections of a learner even on a page of a teacher', async () => {
  await renderMenuAt('/lessons', learner);

  expect(addresses()).toEqual(['/today', '/library', '/level', '/profile']);
});

it('shows no menu when nobody has signed in', async () => {
  server.use(nobodySignedIn);
  const router = createMemoryRouter(
    [{ path: '*', Component: () => [<MainMenu key="menu" />, <p key="page">The page</p>] }],
    { initialEntries: ['/library'] },
  );
  const requests = withRequests(<RouterProvider router={router} />);

  render(requests);

  expect(await screen.findByText('The page')).toBeVisible();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});
