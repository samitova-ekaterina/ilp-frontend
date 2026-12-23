import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it, vi } from 'vitest';
import type { MeResponse } from '../models/api';
import type { Role } from '../models/role';
import { useCurrentRole } from '../services/currentRole';
import { newRequests, withRequests } from '../testing/render';
import { learner, server, signedInAs, teacher, teacherAndLearner } from '../testing/server';
import { RoleIcons, RoleSwitch } from './RoleSwitch';

function openAt(
  path: string,
  role: Role,
  user: MeResponse = teacherAndLearner,
  requests = newRequests(),
) {
  server.use(signedInAs(user));
  const router = createMemoryRouter([{ path: '*', Component: () => <RoleSwitch role={role} /> }], {
    initialEntries: [path],
  });
  render(withRequests(<RouterProvider router={router} />, requests));
  return router;
}

it('names the two icons and their group for a screen reader and leaves out the slash', () => {
  render(<RoleIcons current="teacher" onChoose={() => {}} />);

  const group = screen.getByRole('group', { name: 'Role' });

  expect(group).toContainElement(screen.getByText('/'));
  expect(screen.getByText('/')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('button', { name: 'Teaching' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Learning' })).toHaveAttribute('aria-pressed', 'false');
});

it.each([
  ['Teaching', 'teacher'],
  ['Learning', 'learner'],
] as const)('tells which role the user has chosen with the icon %s', async (name, role) => {
  const user = userEvent.setup();
  const choose = vi.fn();
  render(<RoleIcons current="learner" onChoose={choose} />);

  await user.click(screen.getByRole('button', { name }));

  expect(choose).toHaveBeenCalledExactlyOnceWith(role);
});

it.each([
  ['Learning', 'teacher', '/lessons', 'learner', '/today'],
  ['Teaching', 'learner', '/today', 'teacher', '/lessons'],
] as const)(
  'makes the other role current on %s and opens its home page',
  async (name, role, path, chosen, home) => {
    const user = userEvent.setup();
    const router = openAt(path, role);

    await user.click(await screen.findByRole('button', { name }));

    expect(useCurrentRole.getState().role).toBe(chosen);
    expect(router.state.location.pathname).toBe(home);
  },
);

it('stays on the page when the user presses the icon of the current role', async () => {
  const user = userEvent.setup();
  const router = openAt('/lessons', 'teacher');

  await user.click(await screen.findByRole('button', { name: 'Teaching' }));

  expect(useCurrentRole.getState().role).toBeNull();
  expect(router.state.location.pathname).toBe('/lessons');
});

it.each([
  ['a teacher', teacher],
  ['a learner', learner],
])('shows no icons to %s, who has one role', async (_, user) => {
  const requests = newRequests();
  openAt('/lessons', 'teacher', user, requests);

  // The answer must have reached the icons before the test looks: no icons before it prove nothing.
  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(user));
  await act(() => Promise.resolve());

  expect(screen.queryByRole('group')).not.toBeInTheDocument();
});
