import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { askOnce, takeBack } from '../services/actions';
import { LANGUAGES_KEY } from '../services/languages';
import { newRequests, renderWithRequests, withRequests } from '../testing/render';
import { LANGUAGES_PATH, languages, problem, server } from '../testing/server';
import { LanguageSwitcher } from './LanguageSwitcher';

// The place is empty before the answer too, so a test looks at it only after the answer has come.
async function thePlaceAfter(status: 'success' | 'error') {
  const requests = newRequests();
  const { container } = render(withRequests(<LanguageSwitcher />, requests));
  await waitFor(() => expect(requests.getQueryState(LANGUAGES_KEY)?.status).toBe(status));
  return container;
}

it('offers the other of two languages under its own name and in its language', async () => {
  renderWithRequests(<LanguageSwitcher />);

  const russian = await screen.findByRole('button', { name: 'Русский' });

  expect(russian).toHaveAttribute('lang', 'ru');
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
});

it('shows the interface in the language a user has chosen and then offers the first one', async () => {
  const user = userEvent.setup();
  renderWithRequests(<LanguageSwitcher />);
  const russian = await screen.findByRole('button', { name: 'Русский' });

  await user.click(russian);

  expect(await screen.findByRole('button', { name: 'English' })).toHaveAttribute('lang', 'en');
  expect(document.documentElement).toHaveAttribute('lang', 'ru');
  expect(localStorage.getItem('ilp.language')).toBe('ru');
});

it('lists three languages as a group under their own names and marks the language of the interface', async () => {
  server.use(
    http.get(LANGUAGES_PATH, () =>
      HttpResponse.json([...languages, { code: 'lt', name: 'Lithuanian' }]),
    ),
  );
  renderWithRequests(<LanguageSwitcher />);

  const group = await screen.findByRole('group', { name: 'Interface language' });

  expect(group).toBeVisible();
  expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Русский' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'Lietuvių' })).toHaveAttribute('lang', 'lt');
});

it('shows the interface in the language a user has chosen in the group and marks it', async () => {
  const user = userEvent.setup();
  server.use(
    http.get(LANGUAGES_PATH, () =>
      HttpResponse.json([...languages, { code: 'lt', name: 'Lithuanian' }]),
    ),
  );
  renderWithRequests(<LanguageSwitcher />);
  const russian = await screen.findByRole('button', { name: 'Русский' });

  await user.click(russian);

  expect(await screen.findByRole('group', { name: 'Язык интерфейса' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Русский' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'false');
  expect(document.documentElement).toHaveAttribute('lang', 'ru');
});

it('shows nothing when there is one language and nothing to change to', async () => {
  server.use(http.get(LANGUAGES_PATH, () => HttpResponse.json([languages[0]])));

  const place = await thePlaceAfter('success');

  expect(place).toBeEmptyDOMElement();
});

it('leaves its place empty until the list comes: the page tells of the wait itself', async () => {
  server.use(
    http.get(LANGUAGES_PATH, async () => {
      await delay(50);
      return HttpResponse.json(languages);
    }),
  );

  const { container } = renderWithRequests(<LanguageSwitcher />);

  expect(container).toBeEmptyDOMElement();
  expect(await screen.findByRole('button', { name: 'Русский' })).toBeVisible();
});

it('shows nothing when the list of languages did not come', async () => {
  server.use(
    http.get(LANGUAGES_PATH, () =>
      HttpResponse.json(problem(500, 'internal-error'), { status: 500 }),
    ),
  );

  const place = await thePlaceAfter('error');

  expect(place).toBeEmptyDOMElement();
});

it.each([
  ['the other of two languages', languages],
  ['each of three languages', [...languages, { code: 'lt', name: 'Lithuanian' }]],
])('closes %s while an account is being created in the language of the screen', async (_, all) => {
  server.use(http.get(LANGUAGES_PATH, () => HttpResponse.json(all)));
  renderWithRequests(<LanguageSwitcher />);
  await screen.findByRole('button', { name: 'Русский' });

  act(() => void askOnce('registration'));
  screen.getAllByRole('button').forEach((button) => expect(button).toBeDisabled());

  act(() => takeBack('registration'));
  screen.getAllByRole('button').forEach((button) => expect(button).toBeEnabled());
});
