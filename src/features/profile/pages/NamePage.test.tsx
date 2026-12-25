import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it } from 'vitest';
import { noteAnActionDone } from '../../../shared/services/laterChoices';
import { shownMessages } from '../../../shared/testing/messages';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { enter } from '../../../shared/testing/enter';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { openPageAt } from '../../../shared/testing/pageAt';
import { liza, ME_PATH, problem, server, signedInAs } from '../../../shared/testing/server';
import NamePage from './NamePage';

afterEach(() => onlineManager.setOnline(true));

function openTheName(user = liza) {
  return openPageAt('/profile/name', NamePage, user, '/profile');
}

it('shows Back, the heading and the saved name in its field', async () => {
  openTheName();

  expect(await screen.findByRole('heading', { level: 1, name: 'Name' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/profile');
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Liza'));
  expect(screen.getByRole('button', { name: 'Save' })).toBeVisible();
});

it('starts with an empty field when the user has no name', async () => {
  openTheName({ ...liza, displayName: null });

  expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('');
});

it.each([
  ['spaces only', '   ', 'Enter a name'],
  ['101 signs', 'a'.repeat(101), 'At most 100 characters'],
])('does not send a name of %s and says why under the field', async (_, name, why) => {
  const user = userEvent.setup();
  openTheName();
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(field).toHaveValue('Liza'));

  await user.clear(field);
  await enter(user, field, name);
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText(why)).toBeVisible();
  expect(field).toHaveAttribute('aria-invalid', 'true');
});

it('saves the name, goes back to the profile and says it is saved', async () => {
  const user = userEvent.setup();
  let sent: unknown = null;
  const answer = anAnswerHeldBack();
  server.use(
    http.patch(ME_PATH, async ({ request }) => {
      sent = await request.json();
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openTheName();
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(field).toHaveValue('Liza'));
  server.use(signedInAs({ ...liza, displayName: 'Liza K.' }));

  await user.clear(field);
  await user.type(field, 'Liza K.');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(field).toBeDisabled();
  answer.letItGo();
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual({ displayName: 'Liza K.' });
  expect(shownMessages()).toEqual(['Name saved.']);
});

it('puts the refusal of the server about the name under the field', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(
        { ...problem(400, 'common.bad-request'), errors: [{ field: 'displayName', code: 'size' }] },
        { status: 400 },
      ),
    ),
  );
  openTheName();
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Liza'));

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('At most 100 characters')).toBeVisible();
});

it('says a refusal without a field under the field, with the field marked by it', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  server.use(
    http.patch(ME_PATH, () =>
      HttpResponse.json(problem(400, 'common.bad-request'), { status: 400 }),
    ),
  );
  openTheName();
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(field).toHaveValue('Liza'));

  await user.click(screen.getByRole('button', { name: 'Save' }));

  const line = await screen.findByText('The text has a hidden character. Type it again.');
  expect(field).toHaveAttribute(
    'aria-describedby',
    expect.stringContaining(line.closest('[id]')!.id),
  );
});

it('opens the field again when the server refuses the name, and puts the focus on it', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  const answer = anAnswerHeldBack();
  server.use(
    http.patch(ME_PATH, async () => {
      await answer.held();
      return HttpResponse.json(
        {
          ...problem(400, 'common.bad-request'),
          errors: [{ field: 'displayName', code: 'blank' }],
        },
        { status: 400 },
      );
    }),
  );
  openTheName();
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(field).toHaveValue('Liza'));
  await user.type(field, ' K.');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Saving…' });
  expect(field).toBeDisabled();

  answer.letItGo();

  await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
  expect(field).toBeEnabled();
  expect(field).toHaveFocus();
});

it('keeps the name typed here when another tab has saved one meanwhile, says why and sends it at the next press', async () => {
  silenceTheErrorLog();
  const user = userEvent.setup();
  const sent: unknown[] = [];
  server.use(
    http.patch(ME_PATH, async ({ request }) => {
      sent.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openTheName();
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await waitFor(() => expect(field).toHaveValue('Liza'));
  await user.type(field, ' K.');
  act(() => onlineManager.setOnline(false));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();

  noteAnActionDone('name');
  act(() => onlineManager.setOnline(true));

  const line = await screen.findByText('Changed in another window.');
  expect(field).toHaveAttribute(
    'aria-describedby',
    expect.stringContaining(line.closest('[id]')!.id),
  );
  expect(field).toHaveValue('Liza K.');
  expect(sent).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual([{ displayName: 'Liza K.' }]);
});
