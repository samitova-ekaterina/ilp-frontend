import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import type { MeResponse } from '../shared/models/api';
import { askOnce } from '../shared/services/actions';
import { forgetTheUser } from '../shared/services/me';
import { anAnswerHeldBack } from '../shared/testing/heldAnswer';
import { newRequests, withRequests } from '../shared/testing/render';
import { learner, ME_PATH, server, signedInAs } from '../shared/testing/server';
import { StatisticsQuestion } from './StatisticsQuestion';

const CONSENT_PATH = '/api/v1/users/me/statistics-consent';

const turned18: MeResponse = {
  ...learner,
  interfaceLanguage: 'en',
  statisticsConsentQuestionPending: true,
};

function askTheQuestion(user: MeResponse = turned18) {
  server.use(signedInAs(user));
  const requests = newRequests();
  render(withRequests(<StatisticsQuestion />, requests));
  return requests;
}

it('asks a user who has turned 18 with the switch off', async () => {
  askTheQuestion();

  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });

  await waitFor(() => expect(dialog).toHaveAttribute('open'));
  expect(dialog).toHaveTextContent(
    'You have turned 18, so we ask again. You can change this later in Profile.',
  );
  expect(within(dialog).getByRole('switch', { name: 'Statistics' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});

it.each([
  ['on', true],
  ['off', false],
])('saves the choice %s and closes when the server no longer asks', async (_, given) => {
  const user = userEvent.setup();
  let sent: unknown = null;
  server.use(
    http.put(CONSENT_PATH, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  askTheQuestion();

  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  server.use(
    signedInAs({ ...turned18, statisticsConsent: given, statisticsConsentQuestionPending: false }),
  );
  if (given) {
    await user.click(within(dialog).getByRole('switch', { name: 'Statistics' }));
  }
  await user.click(within(dialog).getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
  expect(sent).toEqual({ given });
});

it('puts the question off on Cancel until the user signs in again', async () => {
  const user = userEvent.setup();
  const requests = askTheQuestion();

  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(dialog).not.toHaveAttribute('open'));

  await act(async () => {
    forgetTheUser(requests, { tellThatTheSessionEnded: false });
    await requests.refetchQueries({ queryKey: ['me'] });
  });

  await waitFor(() => expect(dialog).toHaveAttribute('open'));
});

it('does not ask a user the server does not ask about', async () => {
  let asked = false;
  server.use(
    http.get(ME_PATH, () => {
      asked = true;
      return HttpResponse.json({ ...turned18, statisticsConsentQuestionPending: false });
    }),
  );
  const requests = newRequests();
  render(withRequests(<StatisticsQuestion />, requests));

  // The answer must have reached the window before the test looks: a closed window before it proves nothing.
  await waitFor(() =>
    expect(requests.getQueryData(['me'])).toMatchObject({
      statisticsConsentQuestionPending: false,
    }),
  );
  await act(() => Promise.resolve());

  expect(asked).toBe(true);
  expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
});

it.each([
  ['on', true],
  ['off', false],
])('keeps the switch at the choice sent, %s, until the answer comes', async (_, given) => {
  const answer = anAnswerHeldBack();
  let sent: unknown = null;
  server.use(
    http.put(CONSENT_PATH, async ({ request }) => {
      sent = await request.json();
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  askTheQuestion();
  const user = userEvent.setup();
  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  const row = within(dialog).getByRole('switch', { name: 'Statistics' });
  if (given) {
    await user.click(row);
  }

  await user.click(within(dialog).getByRole('button', { name: 'Save' }));
  await within(dialog).findByRole('button', { name: 'Saving…' });
  await user.click(row);

  expect(row).toHaveAttribute('aria-disabled', 'true');
  expect(row).toHaveAttribute('aria-checked', String(given));
  server.use(
    signedInAs({ ...turned18, statisticsConsent: given, statisticsConsentQuestionPending: false }),
  );
  answer.letItGo();
  await waitFor(() => expect(sent).toEqual({ given }));
});

it('does not send the choice when the question is closed before the network is back', async () => {
  const user = userEvent.setup();
  askTheQuestion();
  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  onlineManager.setOnline(false);
  await user.click(within(dialog).getByRole('button', { name: 'Save' }));

  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  onlineManager.setOnline(true);

  // No answer is prepared for the choice: a request would fail the test.
  expect(dialog).not.toHaveAttribute('open');
  expect(askOnce('statistics-consent')).toBe(true);
});

it('leaves the choice of the switch of the profile alone when the question is closed', async () => {
  const user = userEvent.setup();
  askTheQuestion();
  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  act(() => {
    askOnce('statistics-consent', true);
  });

  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  expect(askOnce('statistics-consent')).toBe(false);
});

it('does not ask the question while its texts have not come', async () => {
  vi.spyOn(i18n, 'hasResourceBundle').mockReturnValue(false);
  const requests = askTheQuestion();

  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(turned18));
  await act(() => Promise.resolve());

  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
  vi.restoreAllMocks();
});
