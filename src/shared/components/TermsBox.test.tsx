import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import type { PolicyVersionResponse } from '../models/api';
import { renderWithRequests } from '../testing/render';
import { server } from '../testing/server';
import { setInSight, sightWatchers, watched } from '../testing/sight';
import { TermsBox } from './TermsBox';

const POLICY_PATH = '/api/v1/policy-versions/current';
const POLICY: PolicyVersionResponse = {
  versionNumber: '1.1',
  effectiveFrom: '2026-12-10',
  policyText:
    'Terms of use.\n\nYour account. We keep your e-mail.\r\n\r\nStatistics. Only if you agree.\n\n\n',
};

function answer(policy: PolicyVersionResponse = POLICY) {
  server.use(http.get(POLICY_PATH, () => HttpResponse.json(policy)));
}

it('shows the title, the version and every paragraph of the text from the server', async () => {
  answer();
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  const box = await screen.findByRole('region', { name: 'Terms and policy' });

  expect(box).toHaveTextContent('Version 1.1');
  expect(screen.getByText('Terms of use.')).toBeInTheDocument();
  expect(screen.getByText('Your account. We keep your e-mail.')).toBeInTheDocument();
  expect(screen.getByText('Statistics. Only if you agree.')).toBeInTheDocument();
  expect(box.querySelectorAll('p')).toHaveLength(4);
});

it('can be scrolled from the keyboard', async () => {
  const user = userEvent.setup();
  answer();
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  const box = await screen.findByRole('region', { name: 'Terms and policy' });
  await user.tab();

  expect(box).toHaveFocus();
});

it('tells once that the text has been read, when its end comes in sight', async () => {
  answer();
  const read = vi.fn();
  renderWithRequests(<TermsBox onReadToEnd={read} />);
  await screen.findByRole('region', { name: 'Terms and policy' });
  const [end] = watched();

  act(() => setInSight(end, false));
  expect(read).not.toHaveBeenCalled();
  act(() => setInSight(end, true));
  act(() => setInSight(end, false));
  act(() => setInSight(end, true));

  expect(read).toHaveBeenCalledOnce();
});

it('shows the shade at the bottom only while the text goes on below', async () => {
  answer();
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);
  const box = await screen.findByRole('region', { name: 'Terms and policy' });
  const frame = box.parentElement!;
  const [end] = watched();
  const withShade = frame.className;

  act(() => setInSight(end, true));
  expect(frame.className).not.toBe(withShade);
  act(() => setInSight(end, false));

  expect(frame.className).toBe(withShade);
});

it('stops watching the text when it closes', async () => {
  answer();
  const { unmount } = renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);
  await screen.findByRole('region', { name: 'Terms and policy' });
  expect(sightWatchers()).toBe(1);

  unmount();

  expect(sightWatchers()).toBe(0);
});

it('watches the end inside the box, not in the whole window', async () => {
  answer();
  const observe = vi.spyOn(window, 'IntersectionObserver');
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);
  const box = await screen.findByRole('region', { name: 'Terms and policy' });

  expect(observe).toHaveBeenCalledWith(expect.any(Function), { root: box });
  observe.mockRestore();
});

it('says the terms did not load and loads them again when a user asks', async () => {
  const user = userEvent.setup();
  answer();
  // The handler given last answers first; once it has answered, the one before it answers.
  server.use(http.get(POLICY_PATH, () => HttpResponse.error(), { once: true }));
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  expect(await screen.findByText('The terms did not load.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('region', { name: 'Terms and policy' })).toBeInTheDocument();
});

it('shows the waiting while the terms load', async () => {
  answer();
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  expect(screen.getByRole('status')).toBeInTheDocument();
  await screen.findByRole('region', { name: 'Terms and policy' });
});

it('speaks the language of the interface', async () => {
  await i18n.changeLanguage('ru');
  answer();
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  const box = await screen.findByRole('region', { name: 'Условия и политика' });

  await waitFor(() => expect(box).toHaveTextContent('Версия 1.1'));
});
