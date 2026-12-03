import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it } from 'vitest';
import { silenceTheErrorLog } from '../shared/testing/log';
import { LANGUAGES_PATH, problem, server } from '../shared/testing/server';
import { App } from './App';
import { queryClient } from './queryClient';
import { router } from './router';

async function openAppAt(path: string) {
  await router.navigate(path);
  render(<App />);
}

afterEach(() => {
  queryClient.clear();
});

it.each([
  ['/sign-in', 'Sign in'],
  ['/lessons', 'Lessons'],
  ['/lessons/5', 'Lesson summary'],
  ['/students', 'Students'],
  ['/students/7', 'Student card'],
  ['/students/7/proposals/3', 'Adaptation proposal with rationale'],
  ['/students/7/homework/new', 'Homework assignment'],
  ['/library', "Author's library"],
  ['/library/upload', 'Material upload'],
  ['/library/materials/2/split', 'Document split'],
  ['/library/materials/2/report', 'Parsing report'],
  ['/library/materials/2/flagged', 'Confirmation of flagged items'],
  ['/library/exercises/9/presentation', 'Exercise presentation'],
  ['/today', 'Daily queue'],
  ['/today/tasks/4', 'Task and answer result'],
  ['/level', 'My level'],
  ['/profile', 'Profile and settings'],
])('opens at the address %s the page with the heading "%s"', async (path, heading) => {
  await openAppAt(path);

  const title = await screen.findByRole('heading', { level: 1, name: heading });

  expect(title).toBeVisible();
  expect(document.title).toBe(`${heading} - ILP`);
});

it('opens the sign-in page at the address of the application itself', async () => {
  await openAppAt('/');

  const title = await screen.findByRole('heading', { level: 1, name: 'Sign in' });

  expect(title).toBeVisible();
  expect(router.state.location.pathname).toBe('/sign-in');
});

it('shows the sign-in page without the menu and with the choice of the language', async () => {
  await openAppAt('/sign-in');

  const languages = await screen.findByRole('group', { name: 'Interface language' });

  expect(within(languages).getAllByRole('button')).toHaveLength(2);
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('opens the section a person has chosen in the menu', async () => {
  const user = userEvent.setup();
  await openAppAt('/lessons');
  const menu = await screen.findByRole('navigation', { name: 'Sections' });
  const students = within(menu)
    .getAllByRole('link')
    .find((link) => link.getAttribute('href') === '/students');

  await user.click(students!);

  expect(await screen.findByRole('heading', { level: 1, name: 'Students' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/students');
});

it('says that nothing is found at an unknown address and keeps the menu', async () => {
  await openAppAt('/no-such-page');

  const message = await screen.findByRole('alert');

  expect(message).toHaveTextContent(/^Nothing found$/);
  expect(screen.getByRole('navigation', { name: 'Sections' })).toBeVisible();
});

it('lets a person skip the menu and go straight to the content', async () => {
  await openAppAt('/lessons');

  const skip = await screen.findByRole('link', { name: 'Skip to content' });

  expect(skip).toHaveAttribute('href', '#content');
  expect(screen.getByRole('main')).toHaveAttribute('id', 'content');
});

it('shows the pages in Russian after a person has chosen Russian', async () => {
  const user = userEvent.setup();
  await openAppAt('/sign-in');

  await user.click(await screen.findByRole('button', { name: 'Русский' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Вход' })).toBeVisible();
});

it('keeps the sign-in page and shows the spare message when the list of languages is refused', async () => {
  silenceTheErrorLog();
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(400, 'bad-request'), { status: 400 })),
  );

  await openAppAt('/sign-in');

  expect(await screen.findByText('It did not work.')).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(screen.queryByRole('group', { name: 'Interface language' })).not.toBeInTheDocument();
});

it('shows a message a person can close', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(400, 'bad-request'), { status: 400 })),
  );
  await openAppAt('/sign-in');
  const close = await screen.findByRole('button', { name: 'Close the message' });

  await user.click(close);

  expect(screen.queryByText('It did not work.')).not.toBeInTheDocument();
});
