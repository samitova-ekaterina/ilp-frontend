import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import type { LearningLinkResponse, MeResponse } from '../../../shared/models/api';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { withRequests } from '../../../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  learner,
  server,
  signedInAs,
  teacherAndLearner,
} from '../../../shared/testing/server';
import DailyQueuePage from './DailyQueuePage';

const own: LearningLinkResponse = {
  id: 'own',
  kind: 'self_directed',
  groups: [],
  startedAt: '2026-12-01T10:00:00Z',
  studyLanguage: 'en',
  teacherName: null,
};

const withTeacher: LearningLinkResponse = {
  ...own,
  id: 'with-teacher',
  kind: 'with_teacher',
  teacherName: 'Anna Kowalska',
};

const englishLearner: MeResponse = { ...learner, interfaceLanguage: 'en' };

function openThePage(links: LearningLinkResponse[] | null, user: MeResponse = englishLearner) {
  server.use(signedInAs(user));
  if (links !== null) {
    server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.json(links)));
  }
  render(<MemoryRouter>{withRequests(<DailyQueuePage />)}</MemoryRouter>);
}

it.each([
  ['no link', []],
  ['only a link of the own learning', [own]],
])('tells a learner with %s that there is nothing to practise yet', async (_, links) => {
  openThePage(links);

  expect(await screen.findByText('Nothing to practise yet')).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

it.each([
  ['only a link with a teacher', [withTeacher]],
  ['also a link of the own learning', [own, withTeacher]],
])('tells a learner with a teacher, with %s, that there are no tasks today', async (_, links) => {
  openThePage(links);

  expect(await screen.findByText('No tasks for today')).toBeVisible();
  expect(screen.queryByText('Nothing to practise yet')).not.toBeInTheDocument();
});

it('shows that the page is loading until the links have come', async () => {
  server.use(
    http.get(LEARNING_LINKS_PATH, async () => {
      await delay(100);
      return HttpResponse.json([]);
    }),
  );
  openThePage(null);

  expect(await screen.findByRole('status')).toHaveTextContent('Loading…');
  expect(await screen.findByText('Nothing to practise yet')).toBeVisible();
});

it('says why the links did not come and asks them again on Try again', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  let attempts = 0;
  server.use(
    http.get(LEARNING_LINKS_PATH, () => {
      attempts += 1;
      return attempts === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([own]);
    }),
  );
  openThePage(null);

  const message = await screen.findByRole('alert');
  expect(message).toHaveTextContent('This page failed to open');
  expect(message).toHaveTextContent('It did not work. Try again in a minute.');
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Nothing to practise yet')).toBeVisible();
  expect(attempts).toBe(2);
});

it('says that there is no connection when the server does not answer', async () => {
  silenceTheErrorLog();
  server.use(http.get(LEARNING_LINKS_PATH, () => HttpResponse.error()));
  openThePage(null);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No connection. Check your internet connection.',
  );
});

it('gives a user with both roles the icons of the roles, the current one pressed', async () => {
  openThePage([], teacherAndLearner);

  const learning = await screen.findByRole('button', { name: 'Learning' });

  expect(learning).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Teaching' })).toHaveAttribute('aria-pressed', 'false');
});

it('gives a user with one role no icons of the roles', async () => {
  openThePage([]);

  await screen.findByText('Nothing to practise yet');

  expect(screen.queryByRole('group', { name: 'Role' })).not.toBeInTheDocument();
});
