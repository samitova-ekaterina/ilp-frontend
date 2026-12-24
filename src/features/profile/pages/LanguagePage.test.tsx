import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { shownMessages } from '../../../shared/testing/messages';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { openPageAt } from '../../../shared/testing/pageAt';
import {
  languages,
  LANGUAGES_PATH,
  liza,
  ME_PATH,
  problem,
  server,
} from '../../../shared/testing/server';
import LanguagePage from './LanguagePage';

it('offers the languages of the server with the saved one chosen', async () => {
  openPageAt('/profile/language', LanguagePage, liza, '/profile');

  expect(await screen.findByRole('combobox', { name: 'Language' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Language' })).toBeVisible();
  const list = screen.getByRole('combobox', { name: 'Language' });
  await waitFor(() => expect(list).toHaveValue('en'));
  expect(screen.getByRole('option', { name: 'Russian' })).toHaveAttribute('lang', 'ru');
});

it('saves the language, turns the screen to it and says so in it', async () => {
  const user = userEvent.setup();
  let sent: unknown = null;
  server.use(
    http.patch(ME_PATH, async ({ request }) => {
      sent = await request.json();
      server.use(http.get(ME_PATH, () => HttpResponse.json({ ...liza, interfaceLanguage: 'ru' })));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openPageAt('/profile/language', LanguagePage, liza, '/profile');
  const list = await screen.findByRole('combobox', { name: 'Language' });
  await waitFor(() => expect(list).toHaveValue('en'));

  await user.selectOptions(list, 'ru');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual({ interfaceLanguage: 'ru' });
  expect(i18n.resolvedLanguage).toBe('ru');
  expect(shownMessages()).toEqual(['Язык сохранён.']);
});

it('says a refusal of the server under the list and stays on the screen', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(
        {
          ...problem(400, 'common.bad-request'),
          errors: [{ field: 'interfaceLanguage', code: 'unknown' }],
        },
        { status: 400 },
      ),
    ),
  );
  const router = openPageAt('/profile/language', LanguagePage, liza, '/profile');
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('en'));

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Check this field')).toBeVisible();
  expect(router.state.location.pathname).toBe('/profile/language');
});

it('says a refusal without a field as a line under the list', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(problem(400, 'common.bad-request'), { status: 400 }),
    ),
  );
  openPageAt('/profile/language', LanguagePage, liza, '/profile');
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('en'));

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('The text has a hidden character. Type it again.')).toBeVisible();
});

it('opens the form only with the list, so the language seen is the language sent', async () => {
  const user = userEvent.setup();
  let letTheListGo = () => {};
  const untilTheList = new Promise<void>((resolve) => {
    letTheListGo = resolve;
  });
  let sent: unknown = null;
  server.use(
    http.get(LANGUAGES_PATH, async () => {
      await untilTheList;
      document.cookie = 'XSRF-TOKEN=token-of-the-prepared-server; Path=/';
      return HttpResponse.json(languages);
    }),
    http.patch(ME_PATH, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openPageAt('/profile/language', LanguagePage, { ...liza, interfaceLanguage: 'ru' }, '/profile');

  expect(await screen.findByRole('heading', { level: 1, name: 'Language' })).toBeVisible();
  expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

  letTheListGo();
  const list = await screen.findByRole('combobox', { name: 'Language' });
  await waitFor(() => expect(list).toHaveValue('ru'));
  expect(screen.getByRole('option', { name: 'Russian', selected: true })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(sent).toEqual({ interfaceLanguage: 'ru' }));
});

it('says on the page that the list did not come, once, and asks for it again', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  let failing = true;
  server.use(
    http.get(LANGUAGES_PATH, () =>
      failing
        ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
        : HttpResponse.json(languages),
    ),
  );
  openPageAt('/profile/language', LanguagePage, liza, '/profile');

  const tryAgain = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This page failed to open');
  expect(useToasts.getState().toasts).toEqual([]);
  failing = false;
  await user.click(tryAgain);

  const list = await screen.findByRole('combobox', { name: 'Language' });
  await waitFor(() => expect(list).toHaveValue('en'));
});

it('closes the list while the choice is being saved', async () => {
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  server.use(
    http.patch(ME_PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openPageAt('/profile/language', LanguagePage, liza, '/profile');
  const list = await screen.findByRole('combobox', { name: 'Language' });
  await waitFor(() => expect(list).toHaveValue('en'));

  await user.selectOptions(list, 'ru');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Saving…' });

  expect(list).toBeDisabled();
  answer.letItGo();
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
});
