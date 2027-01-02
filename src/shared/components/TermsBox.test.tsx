import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import type { PolicyVersionResponse } from '../models/api';
import { anAnswerHeldBack } from '../testing/heldAnswer';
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

it('is read to the end also where nothing waits for it', async () => {
  answer();
  renderWithRequests(<TermsBox />);
  const box = await screen.findByRole('region', { name: 'Terms and policy' });
  const withShade = box.parentElement!.className;

  act(() => setInSight(watched()[0], true));

  expect(box.parentElement!.className).not.toBe(withShade);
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

it.each([[[false, true]], [[true, false]]])(
  'counts the text as read to the end also when two changes are told at once: %j',
  async (changes) => {
    answer();
    const onReadToEnd = vi.fn();
    renderWithRequests(<TermsBox onReadToEnd={onReadToEnd} />);
    const box = await screen.findByRole('region', { name: 'Terms and policy' });
    const [end] = watched();
    const withShade = box.parentElement!.className;

    act(() => setInSight(end, ...changes));

    expect(onReadToEnd).toHaveBeenCalledOnce();
    expect(box.parentElement!.className === withShade).toBe(!changes.at(-1));
  },
);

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

it('says the terms did not load each time and keeps the focus in its place until they come', async () => {
  const user = userEvent.setup();
  const second = anAnswerHeldBack();
  let asked = 0;
  server.use(
    http.get(POLICY_PATH, async () => {
      asked += 1;
      if (asked === 2) {
        await second.held();
      }
      return asked < 3 ? HttpResponse.error() : HttpResponse.json(POLICY);
    }),
  );
  renderWithRequests(<TermsBox onReadToEnd={vi.fn()} />);

  const place = (await screen.findByText('The terms did not load.')).parentElement!.parentElement!;
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('status')).toBeInTheDocument();
  expect(place).toHaveFocus();
  second.letItGo();
  expect(await screen.findByText('The terms did not load.')).toBeInTheDocument();
  expect(place).toHaveFocus();

  // The keyboard goes on from there.
  await user.tab();
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
  await user.keyboard('{Enter}');
  // The text has the focus as it comes, so the arrows scroll it.
  expect(await screen.findByRole('region', { name: 'Terms and policy' })).toHaveFocus();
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
