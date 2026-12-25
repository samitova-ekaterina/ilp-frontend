import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ComponentType } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { ME_KEY } from '../../../shared/services/me';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { liza, ME_PATH, problem, server, signedInAs } from '../../../shared/testing/server';
import LanguagePage from '../pages/LanguagePage';
import NamePage from '../pages/NamePage';
import TimeZonePage from '../pages/TimeZonePage';

type Case = {
  Page: ComponentType;
  field: string;
  key: 'displayName' | 'interfaceLanguage' | 'timeZone';
  other: string;
  theirs: string;
};

const CASES: Case[] = [
  { Page: NamePage, field: 'Name', key: 'displayName', other: 'Draft', theirs: 'Later' },
  {
    Page: LanguagePage,
    field: 'Language',
    key: 'interfaceLanguage',
    other: liza.interfaceLanguage === 'en' ? 'ru' : 'en',
    theirs: liza.interfaceLanguage === 'en' ? 'ru' : 'en',
  },
  {
    Page: TimeZonePage,
    field: 'Time zone',
    key: 'timeZone',
    other: 'Asia/Tokyo',
    theirs: 'Europe/Paris',
  },
];

async function opened({ Page, field, key }: Case, user: MeResponse = liza) {
  server.use(signedInAs(user));
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  requests.setQueryData(ME_KEY, user);
  const router = createMemoryRouter(
    [
      { path: '/profile/form', Component: Page },
      { path: '/profile', Component: () => <h1>Profile</h1> },
    ],
    { initialEntries: ['/profile/form'] },
  );
  render(withRequests(<RouterProvider router={router} />, requests));
  const input = await screen.findByLabelText<HTMLInputElement | HTMLSelectElement>(field);
  await waitFor(() => expect(input).toHaveValue(user[key]));
  const hands = userEvent.setup();
  return {
    user: hands,
    input: () => screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(field),
    choose: async (value: string) => {
      const now = screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(field);
      if (now instanceof HTMLSelectElement) {
        await hands.selectOptions(now, value);
      } else {
        await hands.clear(now);
        await hands.type(now, value);
      }
    },
    // The page hears of the new data in a turn of its own, and only then would it draw them.
    changedElsewhere: (value: string) =>
      act(async () => {
        requests.setQueryData<MeResponse>(ME_KEY, (me) => me && { ...me, [key]: value });
        await new Promise((drawn) => setTimeout(drawn, 20));
      }),
  };
}

it.each(CASES)(
  'keeps the saved value chosen again and pressed, when another tab has saved a different one: $field',
  async (one) => {
    let sent: unknown = null;
    server.use(
      http.patch(ME_PATH, async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user, input, choose, changedElsewhere } = await opened(one);
    await choose(one.other);
    await choose(String(liza[one.key]));
    onlineManager.setOnline(false);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await changedElsewhere(one.theirs);

    act(() => onlineManager.setOnline(true));

    expect(await screen.findByText('Changed in another window.')).toBeVisible();
    expect(input()).toHaveValue(liza[one.key]);
    expect(sent).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual({ [one.key]: liza[one.key] }));
  },
);

it('keeps in the list a zone the browser does not name, once it was pressed', async () => {
  server.use(http.patch(ME_PATH, () => new HttpResponse(null, { status: 503 })));
  silenceTheErrorLog();
  const { user, input, changedElsewhere } = await opened(CASES[2]!, {
    ...liza,
    timeZone: 'Mars/Olympus',
  });
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

  await changedElsewhere('Europe/Paris');

  expect(input()).toHaveValue('Mars/Olympus');
});

it.each(CASES)(
  'keeps what was pressed also after the second press, when another tab has saved a different one: $field',
  async (one) => {
    silenceTheErrorLog();
    const sent: unknown[] = [];
    server.use(
      http.patch(ME_PATH, async ({ request }) => {
        sent.push(await request.json());
        return new HttpResponse(null, { status: 503 });
      }),
    );
    const { user, input, changedElsewhere } = await opened(one);
    const press = async (times: number) => {
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(sent).toHaveLength(times));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    };
    await press(1);
    await changedElsewhere(one.theirs);

    await press(2);
    expect(input()).toHaveValue(liza[one.key]);
    await press(3);

    expect(sent).toEqual(Array(3).fill({ [one.key]: liza[one.key] }));
  },
);

it.each(CASES)('takes the refusal of the field away at the next choice: $field', async (one) => {
  silenceTheErrorLog();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(
        { ...problem(400, 'common.bad-request'), errors: [{ field: one.key, code: 'unknown' }] },
        { status: 400 },
      ),
    ),
  );
  const { user, input, choose } = await opened(one);
  await choose(one.other);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Check this field')).toBeVisible();
  expect(input()).toHaveValue(one.other);

  await choose(String(liza[one.key]));

  await waitFor(() => expect(screen.queryByText('Check this field')).not.toBeInTheDocument());
});

it.each(CASES)('follows the saved value until the user has chosen another: $field', async (one) => {
  const { input, changedElsewhere } = await opened(one);

  await changedElsewhere(one.theirs);

  await waitFor(() => expect(input()).toHaveValue(one.theirs));
});
