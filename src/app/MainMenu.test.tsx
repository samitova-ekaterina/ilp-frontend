import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, expect, it } from 'vitest';
import { MainMenu } from './MainMenu';
import { useMenuRole } from './menuRole';

function renderMenuAt(path: string) {
  const router = createMemoryRouter([{ path: '*', Component: MainMenu }], {
    initialEntries: [path],
  });
  render(<RouterProvider router={router} />);
  return router;
}

function addresses(): (string | null)[] {
  return screen.getAllByRole('link').map((link) => link.getAttribute('href'));
}

beforeEach(() => {
  useMenuRole.setState({ role: 'teacher' });
});

it('is a named list of sections under the name of the product', () => {
  renderMenuAt('/lessons');

  const menu = screen.getByRole('navigation', { name: 'Sections' });

  expect(menu).toHaveTextContent('ILP');
  expect(screen.getAllByRole('listitem')).toHaveLength(4);
});

it('shows the sections of a teacher on a page of a teacher', () => {
  renderMenuAt('/students/7');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/lessons', '/students', '/library', '/profile']);
  expect(links[0]).toHaveTextContent('Lessons');
  expect(links[3]).toHaveTextContent('Profile and settings');
});

it('shows the sections of a learner on a page of a learner', () => {
  renderMenuAt('/today');

  const links = screen.getAllByRole('link');

  expect(addresses()).toEqual(['/today', '/library', '/level', '/profile']);
  expect(links[2]).toHaveTextContent('My level');
});

it('marks the section the open page belongs to', () => {
  renderMenuAt('/students/7');

  const [lessons, students] = screen.getAllByRole('link');

  expect(students).toHaveAttribute('aria-current', 'page');
  expect(lessons).not.toHaveAttribute('aria-current');
});

it('shows the sections of a teacher on a page both roles share when nothing was opened before', () => {
  renderMenuAt('/library');

  expect(addresses()).toEqual(['/lessons', '/students', '/library', '/profile']);
});

it('keeps the sections of a learner when a learner opens a page both roles share', async () => {
  const router = renderMenuAt('/today');

  await act(() => router.navigate('/library'));

  expect(addresses()).toEqual(['/today', '/library', '/level', '/profile']);
});
