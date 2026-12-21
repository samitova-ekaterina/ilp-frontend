import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DONE_SHOWN_MS, useToasts } from '../services/toasts';
import { QuestionDialog } from './QuestionDialog';
import { ToastList } from './ToastList';

function regions() {
  return { errors: screen.getByRole('alert'), done: screen.getByRole('status') };
}

it('keeps an empty region for errors and one for done actions on the page before any message', () => {
  render(<ToastList />);

  const list = screen.getByRole('region', { name: 'Messages' });

  expect(within(list).getByRole('alert')).toBeEmptyDOMElement();
  expect(within(list).getByRole('status')).toBeEmptyDOMElement();
});

it.each([
  ['errors.network', 'No connection. Check your internet connection.'],
  ['errors.server', 'It did not work. Try again in a minute.'],
  ['errors.unexpected', 'It did not work.'],
] as const)('shows the text of the message %s in the region of errors', (message, text) => {
  render(<ToastList />);

  act(() => useToasts.getState().show(message));

  expect(regions().errors).toHaveTextContent(text);
  expect(regions().done).toBeEmptyDOMElement();
});

it('removes the error a user has closed and leaves the other one', async () => {
  const user = userEvent.setup();
  render(<ToastList />);
  act(() => {
    useToasts.getState().show('errors.network');
    useToasts.getState().show('errors.server');
  });
  const [closeFirst] = screen.getAllByRole('button', { name: 'Close the message' });

  await user.click(closeFirst);

  expect(regions().errors).toHaveTextContent(/^It did not work\. Try again in a minute\.$/);
  expect(screen.getAllByRole('button', { name: 'Close the message' })).toHaveLength(1);
});

it('shows a refusal of the server in the words of its reason, with the time to wait', () => {
  render(<ToastList />);

  act(() =>
    useToasts
      .getState()
      .show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 58 }),
  );

  expect(regions().errors).toHaveTextContent('Too many attempts. Try again in 58 seconds.');
});

it('says the time to wait in the language of the interface', async () => {
  render(<ToastList />);
  act(() =>
    useToasts
      .getState()
      .show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 900 }),
  );

  await act(() => i18n.changeLanguage('ru'));

  expect(regions().errors).toHaveTextContent('Слишком много попыток. Попробуйте через 15 минут.');
});

it('shows a message about a done action in its own region, without a button to close it', () => {
  render(<ToastList />);

  act(() => useToasts.getState().showDone('Link copied'));

  expect(regions().done).toHaveTextContent(/^Link copied$/);
  expect(regions().errors).toBeEmptyDOMElement();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

describe('with the clock of the test', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes a message about a done action off the screen after five seconds', () => {
    render(<ToastList />);
    act(() => useToasts.getState().showDone('Link copied'));

    act(() => vi.advanceTimersByTime(DONE_SHOWN_MS));

    expect(regions().done).toBeEmptyDOMElement();
  });
});

// A page with the messages and a question window, as the frame of a page and a page with a question.
function APageWithAQuestion({ open }: { open: boolean }) {
  return (
    <>
      <ToastList />
      <QuestionDialog
        open={open}
        question="Start teaching?"
        action="Start teaching"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />
    </>
  );
}

it('puts the messages inside an open question window, where they can be closed, and back on the page when it closes', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<APageWithAQuestion open />);
  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });

  act(() => useToasts.getState().show('errors.server'));
  const list = screen.getByRole('region', { name: 'Messages' });
  expect(dialog).toContainElement(list);
  await user.click(within(list).getByRole('button', { name: 'Close the message' }));
  expect(useToasts.getState().toasts).toEqual([]);

  rerender(<APageWithAQuestion open={false} />);
  expect(dialog).not.toContainElement(
    screen.getByRole('region', { name: 'Messages', hidden: true }),
  );
});
