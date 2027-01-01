import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { withRequests } from '../../../shared/testing/render';
import { server, signedInAs, teacher, teacherAndLearner } from '../../../shared/testing/server';
import LessonsPage from './LessonsPage';

function openThePage(user: MeResponse) {
  server.use(signedInAs(user));
  render(<MemoryRouter>{withRequests(<LessonsPage />)}</MemoryRouter>);
}

it('tells a teacher that there are no lessons yet', async () => {
  openThePage(teacher);

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(screen.getByText('No lessons yet')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Upload material' })).toHaveAttribute(
    'href',
    '/library/upload',
  );
  // The place of the main button is of the invitation of a student.
  expect(screen.getByRole('link', { name: 'Upload material' }).className).toContain('accent');
});

it('gives a user with both roles the icons of the roles, Teaching pressed', async () => {
  openThePage(teacherAndLearner);

  const teaching = await screen.findByRole('button', { name: 'Teaching' });

  expect(teaching).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Learning' })).toHaveAttribute('aria-pressed', 'false');
});
