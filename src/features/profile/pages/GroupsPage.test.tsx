import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import type { LearningLinkResponse } from '../../../shared/models/api';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import { shownMessages } from '../../../shared/testing/messages';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  learner,
  problem,
  server,
  signedInAs,
} from '../../../shared/testing/server';
import GroupsPage from './GroupsPage';

const MEMBERSHIP_PATH = '/api/v1/groups/:id/membership';

const withTeacher: LearningLinkResponse = {
  id: 'link-1',
  kind: 'with_teacher',
  groups: [
    { id: 'g-1', name: 'B1 Evening' },
    { id: 'g-2', name: 'B1 Morning' },
  ],
  startedAt: '2026-12-01T10:00:00Z',
  studyLanguage: 'ru',
  teacherName: 'Anna Kowalska',
};

const own: LearningLinkResponse = {
  ...withTeacher,
  id: 'link-2',
  kind: 'self_directed',
  groups: [{ id: 'g-own', name: 'Never shown' }],
  teacherName: null,
};

function openTheGroups(links: LearningLinkResponse[] | null) {
  server.use(signedInAs({ ...learner, interfaceLanguage: 'en' }));
  if (links !== null) {
    server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)));
  }
  const router = createMemoryRouter(
    [
      { path: '/profile/groups', Component: GroupsPage },
      { path: '/profile', Component: () => <h1>Profile</h1> },
    ],
    { initialEntries: ['/profile/groups'] },
  );
  const requests = newRequests();
  render(withRequests(<RouterProvider router={router} />, requests));
  return Object.assign(router, { requests });
}

it('shows each group of a link with a teacher: its name, its language and the teacher', async () => {
  openTheGroups([withTeacher, own]);

  const list = await screen.findByRole('region', { name: 'My groups' });

  expect(screen.getByRole('heading', { level: 1, name: 'My groups' })).toBeVisible();
  expect(within(list).getByText('B1 Evening')).toBeVisible();
  expect(within(list).getAllByText('Russian · Anna Kowalska')).toHaveLength(2);
  expect(within(list).getAllByRole('button', { name: 'Leave group' })).toHaveLength(2);
  expect(screen.queryByText('Never shown')).not.toBeInTheDocument();
});

it('leads back to the profile', async () => {
  const user = userEvent.setup();
  const router = openTheGroups([]);

  await user.click(await screen.findByRole('link', { name: 'Back' }));

  expect(router.state.location.pathname).toBe('/profile');
});

it('says that the learner is in no group, also with only the own learning', async () => {
  openTheGroups([own]);

  expect(await screen.findByText('You are not in any group yet.')).toBeVisible();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

it('shows the code of the language when the list of languages does not have it', async () => {
  openTheGroups([{ ...withTeacher, studyLanguage: 'lt', groups: [{ id: 'g-1', name: 'A2' }] }]);

  expect(await screen.findByText('lt · Anna Kowalska')).toBeVisible();
});

it('shows the language alone when the server gives no name of the teacher', async () => {
  openTheGroups([{ ...withTeacher, teacherName: null, groups: [{ id: 'g-1', name: 'A2' }] }]);

  expect(await screen.findByText('Russian')).toBeVisible();
});

it('shows that the page is loading until the links have come', async () => {
  const answer = anAnswerHeldBack();
  server.use(
    http.get(LEARNING_LINKS_PATH, async () => {
      await answer.held();
      return HttpResponse.json([]);
    }),
  );
  openTheGroups(null);

  expect(await screen.findByRole('status')).toHaveTextContent('Loading…');
  answer.letItGo();
  expect(await screen.findByText('You are not in any group yet.')).toBeVisible();
});

it('says why the links did not come and asks them again on Try again', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  let attempts = 0;
  server.use(
    http.get(LEARNING_LINKS_PATH, () => {
      attempts += 1;
      return attempts === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([]);
    }),
  );
  openTheGroups(null);

  expect(await screen.findByRole('alert')).toHaveTextContent('This page failed to open');
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('You are not in any group yet.')).toBeVisible();
});

it('keeps the list on the screen when a new reading of it fails, and tells nothing', async () => {
  silenceTheErrorLog();
  const { requests } = openTheGroups([withTeacher]);
  await screen.findByText('B1 Evening');
  server.use(http.get(LEARNING_LINKS_PATH, () => new HttpResponse(null, { status: 500 })));

  await act(() => requests.refetchQueries({ queryKey: LEARNING_LINKS_KEY }));
  await waitFor(() =>
    expect(requests.getQueryState(LEARNING_LINKS_KEY)).toMatchObject({ status: 'error' }),
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  expect(screen.getByText('B1 Evening')).toBeVisible();
  expect(screen.queryByText('This page failed to open')).not.toBeInTheDocument();
  expect(shownMessages()).toEqual([]);
});

it('asks before leaving a group, names it and leaves it with the danger button', async () => {
  const user = userEvent.setup();
  let left: string | null = null;
  let links = [withTeacher];
  server.use(
    http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)),
    http.delete(MEMBERSHIP_PATH, ({ params }) => {
      left = String(params.id);
      links = [{ ...withTeacher, groups: [{ id: 'g-2', name: 'B1 Morning' }] }];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheGroups(null);

  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  const dialog = screen.getByRole('dialog', { name: 'Leave the group?' });
  expect(dialog).toHaveTextContent('B1 Evening');
  expect(dialog).toHaveTextContent(
    'Your work stays. You can join again with an invitation from the teacher.',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Leave' }));

  await waitFor(() => expect(screen.queryByText('B1 Evening')).not.toBeInTheDocument());
  expect(dialog).not.toHaveAttribute('open');
  expect(left).toBe('g-1');
  expect(shownMessages()).toEqual(['You left the group.']);
});

it('takes "not found" as done: the window closes and the group goes from the list', async () => {
  const user = userEvent.setup();
  let links = [withTeacher];
  server.use(
    http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)),
    http.delete(MEMBERSHIP_PATH, () => {
      links = [];
      return HttpResponse.json(problem(404, 'common.not-found'), { status: 404 });
    }),
  );
  openTheGroups(null);

  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  await user.click(screen.getByRole('button', { name: 'Leave' }));

  expect(await screen.findByText('You are not in any group yet.')).toBeVisible();
  expect(shownMessages()).toEqual(['You left the group.']);
});

it('keeps the leave button closed with its word of waiting, and Cancel still closes', async () => {
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  server.use(
    http.delete(MEMBERSHIP_PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheGroups([withTeacher]);

  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  await user.click(screen.getByRole('button', { name: 'Leave' }));
  expect(await screen.findByRole('button', { name: 'Leaving…' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
  answer.letItGo();
  await waitFor(() => expect(shownMessages()).toEqual(['You left the group.']));
});

it('opens no question about another group while one group is being left, until its answer comes', async () => {
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  const left: string[] = [];
  server.use(
    http.delete(MEMBERSHIP_PATH, async ({ params }) => {
      left.push(String(params.id));
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheGroups([withTeacher]);
  const [first, second] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  await user.click(screen.getByRole('button', { name: 'Leave' }));
  await screen.findByRole('button', { name: 'Leaving…' });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(first).toBeDisabled();
  expect(second).toBeDisabled();
  await user.click(second!);
  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
  answer.letItGo();

  await waitFor(() => expect(shownMessages()).toEqual(['You left the group.']));
  await waitFor(() => expect(second).toBeEnabled());
  expect(left).toEqual(['g-1']);
});

it('stays in the group on Cancel', async () => {
  const user = userEvent.setup();
  openTheGroups([withTeacher]);

  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
  expect(screen.getByText('B1 Evening')).toBeVisible();
});

it('sends one leaving for two presses of Leave', async () => {
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  const left: string[] = [];
  server.use(
    http.delete(MEMBERSHIP_PATH, async ({ params }) => {
      left.push(String(params.id));
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheGroups([withTeacher]);
  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  const leave = screen.getByRole('button', { name: 'Leave' });

  await user.dblClick(leave);
  answer.letItGo();

  await waitFor(() => expect(shownMessages()).toEqual(['You left the group.']));
  expect(left).toEqual(['g-1']);
});

it('takes a group left out of the list at once, also while the list asked again has not come', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  const again = anAnswerHeldBack();
  let left = false;
  server.use(
    http.get(LEARNING_LINKS_PATH, async () => {
      if (!left) {
        return HttpResponse.json([withTeacher]);
      }
      await again.held();
      return HttpResponse.json([{ ...withTeacher, groups: [{ id: 'g-2', name: 'B1 Morning' }] }]);
    }),
    http.delete(MEMBERSHIP_PATH, () => {
      left = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheGroups(null);

  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  await user.click(screen.getByRole('button', { name: 'Leave' }));

  await waitFor(() => expect(screen.queryByText('B1 Evening')).not.toBeInTheDocument());
  expect(screen.getByText('B1 Morning')).toBeVisible();
  again.letItGo();
});

it('closes the question about a group that has gone from the list meanwhile', async () => {
  const user = userEvent.setup();
  let links = [withTeacher];
  server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)));
  const { requests } = openTheGroups(null);
  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  const dialog = screen.getByRole('dialog', { name: 'Leave the group?' });
  links = [{ ...withTeacher, groups: [{ id: 'g-2', name: 'B1 Morning' }] }];

  await act(() => requests.refetchQueries({ queryKey: ['learning-links'] }));

  await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
});

it('names the group in the question as the list does after it was renamed', async () => {
  const user = userEvent.setup();
  let links = [withTeacher];
  server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)));
  const { requests } = openTheGroups(null);
  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  const dialog = screen.getByRole('dialog', { name: 'Leave the group?' });
  const before = within(dialog).queryByText('B1 Evening');
  links = [{ ...withTeacher, groups: [{ id: 'g-1', name: 'B2 Evening' }] }];

  await act(() => requests.refetchQueries({ queryKey: ['learning-links'] }));

  expect(before).not.toBeNull();
  expect(await within(dialog).findByText('B2 Evening')).toBeInTheDocument();
  expect(dialog).toHaveAttribute('open');
});

it('does not leave the group when the question is closed before the network is back', async () => {
  const user = userEvent.setup();
  openTheGroups([withTeacher]);
  const [first] = await screen.findAllByRole('button', { name: 'Leave group' });
  await user.click(first!);
  onlineManager.setOnline(false);
  await user.click(screen.getByRole('button', { name: 'Leave' }));

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  onlineManager.setOnline(true);

  // No answer is prepared for the leaving: a request would fail the test.
  expect(screen.getAllByRole('button', { name: 'Leave group' })[0]).toBeEnabled();
});
