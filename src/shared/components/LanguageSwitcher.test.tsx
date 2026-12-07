import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { renderWithRequests } from '../testing/render';
import { LANGUAGES_PATH, languages, problem, server } from '../testing/server';
import { LanguageSwitcher } from './LanguageSwitcher';

it('lists every language under its own name', async () => {
  renderWithRequests(<LanguageSwitcher />);

  const group = await screen.findByRole('group', { name: 'Interface language' });

  expect(group).toBeVisible();
  expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('lang', 'en');
  expect(screen.getByRole('button', { name: 'Русский' })).toHaveAttribute('lang', 'ru');
});

it('marks the language the interface is shown in', async () => {
  renderWithRequests(<LanguageSwitcher />);

  const english = await screen.findByRole('button', { name: 'English' });

  expect(english).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Русский' })).toHaveAttribute('aria-pressed', 'false');
});

it('shows the interface in the language a person has chosen', async () => {
  const user = userEvent.setup();
  renderWithRequests(<LanguageSwitcher />);
  const russian = await screen.findByRole('button', { name: 'Русский' });

  await user.click(russian);

  expect(await screen.findByRole('group', { name: 'Язык интерфейса' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Русский' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'false');
  expect(document.documentElement).toHaveAttribute('lang', 'ru');
  expect(localStorage.getItem('ilp.language')).toBe('ru');
});

it('tells that the list is loading until the server answers', async () => {
  server.use(
    http.get(LANGUAGES_PATH, async () => {
      await delay(50);
      return HttpResponse.json(languages);
    }),
  );

  renderWithRequests(<LanguageSwitcher />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading...');
  expect(await screen.findByRole('button', { name: 'English' })).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('shows nothing when the list of languages did not come', async () => {
  server.use(
    http.get(LANGUAGES_PATH, () =>
      HttpResponse.json(problem(500, 'internal-error'), { status: 500 }),
    ),
  );

  const { container } = renderWithRequests(<LanguageSwitcher />);

  await waitFor(() => expect(container).toBeEmptyDOMElement());
});
