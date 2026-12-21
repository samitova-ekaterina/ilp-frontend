import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ComponentType } from 'react';
import { expect, it } from 'vitest';
import { askOnce, type OnceAtATime } from '../../../shared/services/oneAtATime';
import { openPageAt } from '../../../shared/testing/pageAt';
import { liza, ME_PATH, server } from '../../../shared/testing/server';
import { setWideScreen } from '../../../shared/testing/screenWidth';
import EmailPage from './EmailPage';
import LanguagePage from './LanguagePage';
import NamePage from './NamePage';
import PasswordPage from './PasswordPage';
import TimeZonePage from './TimeZonePage';

type Fill = (user: ReturnType<typeof userEvent.setup>) => Promise<void>;

const nothing: Fill = () => Promise.resolve();

const pages: [string, string, ComponentType, OnceAtATime, Fill][] = [
  [
    'the name',
    '/profile/name',
    NamePage,
    'name',
    () => waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Liza')),
  ],
  ['the time zone', '/profile/time-zone', TimeZonePage, 'time-zone', nothing],
  ['the language', '/profile/language', LanguagePage, 'language', nothing],
  [
    'the e-mail',
    '/profile/email',
    EmailPage,
    'email',
    async (user) => {
      await user.type(screen.getByLabelText('New e-mail'), 'liza.new@example.com');
      await user.type(screen.getByLabelText('Current password'), 'the password of Liza');
    },
  ],
  [
    'the password',
    '/profile/password',
    PasswordPage,
    'password',
    async (user) => {
      await user.type(screen.getByLabelText('Current password'), 'the password of Liza');
      await user.type(screen.getByLabelText('New password'), 'a long new password');
    },
  ],
];

it.each(pages)(
  'keeps the form of %s opened again closed while its change is on its way, and sends nothing more',
  async (_, path, Page, action, fill) => {
    setWideScreen(false);
    let sent = 0;
    server.use(
      http.all(`${ME_PATH}*`, ({ request }) => {
        if (request.method === 'GET') {
          return HttpResponse.json({ ...liza, emailConfirmed: false });
        }
        sent += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    askOnce(action);
    openPageAt(path, Page, { ...liza, emailConfirmed: false }, '/profile');

    const button = await screen.findByRole('button', { name: 'Saving…' });
    expect(button).toBeDisabled();
    await fill(userEvent.setup());
    const form = button.closest('form');
    if (form === null) {
      throw new Error('The button stands in no form.');
    }
    // The check of the fields runs before the handler: act waits for both.
    await act(async () => {
      fireEvent.submit(form);
    });

    // A form that sends closes its fields at once: these stay open, and nothing has gone.
    expect(form.querySelector('fieldset:disabled')).toBeNull();
    expect(sent).toBe(0);
  },
);
