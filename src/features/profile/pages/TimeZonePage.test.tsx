import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { openPageAt } from '../../../shared/testing/pageAt';
import { liza, ME_PATH, problem, server } from '../../../shared/testing/server';
import TimeZonePage from './TimeZonePage';

it('offers the zones of the browser with the saved one chosen', async () => {
  openPageAt('/profile/time-zone', TimeZonePage, liza, '/profile');

  expect(await screen.findByRole('heading', { level: 1, name: 'Time zone' })).toBeVisible();
  const list = screen.getByRole('combobox', { name: 'Time zone' });
  await waitFor(() => expect(list).toHaveValue('Europe/Vilnius'));
  expect(screen.getByRole('option', { name: 'Asia/Tokyo' })).toBeInTheDocument();
});

it('keeps a saved zone the browser does not know as the first choice', async () => {
  openPageAt('/profile/time-zone', TimeZonePage, { ...liza, timeZone: 'Mars/Olympus' }, '/profile');

  const list = await screen.findByRole('combobox', { name: 'Time zone' });

  await waitFor(() => expect(list).toHaveValue('Mars/Olympus'));
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Mars/Olympus');
});

it('saves the zone, goes back to the profile and says it is saved', async () => {
  const user = userEvent.setup();
  let sent: unknown = null;
  server.use(
    http.patch(ME_PATH, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openPageAt('/profile/time-zone', TimeZonePage, liza, '/profile');
  const list = await screen.findByRole('combobox', { name: 'Time zone' });
  await waitFor(() => expect(list).toHaveValue('Europe/Vilnius'));

  await user.selectOptions(list, 'Asia/Tokyo');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual({ timeZone: 'Asia/Tokyo' });
  expect(useToasts.getState().toasts).toMatchObject([{ kind: 'done', text: 'Time zone saved.' }]);
});

it('says a refusal of the server about the zone under the list', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(
        { ...problem(400, 'common.bad-request'), errors: [{ field: 'timeZone', code: 'unknown' }] },
        { status: 400 },
      ),
    ),
  );
  openPageAt('/profile/time-zone', TimeZonePage, liza, '/profile');
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveValue('Europe/Vilnius'),
  );

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Check this field')).toBeVisible();
});

it('says a refusal without a field as a line under the list', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(problem(400, 'common.bad-request'), { status: 400 }),
    ),
  );
  openPageAt('/profile/time-zone', TimeZonePage, liza, '/profile');
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveValue('Europe/Vilnius'),
  );

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('The text has a hidden character. Type it again.')).toBeVisible();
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
  const router = openPageAt('/profile/time-zone', TimeZonePage, liza, '/profile');
  const list = await screen.findByRole('combobox', { name: 'Time zone' });
  await waitFor(() => expect(list).toHaveValue('Europe/Vilnius'));

  await user.selectOptions(list, 'Asia/Tokyo');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Saving…' });

  expect(list).toBeDisabled();
  answer.letItGo();
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
});
