import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DONE_SHOWN_MS, useToasts } from '../services/toasts';
import { QuestionDialog } from './QuestionDialog';
import { takeTheLostFocus } from '../services/lostFocus';
import { useToastHost } from '../services/toastHost';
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

  act(() => useToasts.getState().showDone('emailLine.sent'));

  expect(regions().done).toHaveTextContent(/^Letter sent\.$/);
  expect(regions().errors).toBeEmptyDOMElement();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('says a done action in the language of the screen, also when it changes while the message is shown', async () => {
  render(<ToastList />);
  act(() => useToasts.getState().showDone('emailLine.sent'));
  expect(regions().done).toHaveTextContent(/^Letter sent\.$/);

  await act(() => i18n.changeLanguage('ru'));

  expect(regions().done).toHaveTextContent(/^Письмо отправлено\.$/);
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
    act(() => useToasts.getState().showDone('emailLine.sent'));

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

it('puts a message of an action of the open window inside it, where it can be closed', async () => {
  const user = userEvent.setup();
  render(<APageWithAQuestion open />);
  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });

  act(() => useToasts.getState().show('errors.server', undefined, useToastHost.getState().opening));
  const alert = within(dialog).getByRole('alert');
  expect(alert).toHaveTextContent('It did not work. Try again in a minute.');
  await user.click(within(alert).getByRole('button', { name: 'Close the message' }));

  expect(useToasts.getState().toasts).toEqual([]);
});

it('keeps a message of an action started elsewhere out of the open window, on the page behind it', () => {
  render(<APageWithAQuestion open />);
  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });

  act(() => useToasts.getState().showDone('emailLine.sent'));

  expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
  expect(
    within(screen.getByRole('region', { name: 'Messages', hidden: true })).getByRole('status', {
      hidden: true,
    }),
  ).toHaveTextContent('Letter sent.');
});

it('keeps a message of an earlier opening of the same window out of the next opening', () => {
  const { rerender } = render(<APageWithAQuestion open />);
  const earlier = useToastHost.getState().opening;
  rerender(<APageWithAQuestion open={false} />);
  rerender(<APageWithAQuestion open />);
  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });

  act(() => useToasts.getState().showDone('emailLine.sent', earlier));

  expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
});

it('shows the messages of the window on the page once the window is closed', () => {
  const { rerender } = render(<APageWithAQuestion open />);
  act(() => useToasts.getState().show('errors.server', undefined, useToastHost.getState().opening));

  rerender(<APageWithAQuestion open={false} />);

  expect(screen.getByRole('region', { name: 'Messages' })).toHaveTextContent(
    'It did not work. Try again in a minute.',
  );
  expect(useToastHost.getState()).toEqual({ host: null, opening: null });
});

describe('the focus on the button of a message that goes', () => {
  it.each([
    ['its button had it', (close: HTMLElement) => close.focus()],
    ['the content had it, as after the mouse in Safari', () => screen.getByRole('main').focus()],
  ])('stays on the content when the page is drawn anew: %s', (_, before) => {
    useToasts.getState().show('errors.network');
    render(
      <>
        <ToastList />
        <main tabIndex={-1}>
          <h1 tabIndex={-1}>Today</h1>
        </main>
      </>,
    );
    const close = screen.getByRole('button', { name: 'Close the message' });
    before(close);

    fireEvent.click(close, { detail: 1 });
    takeTheLostFocus(screen.getByRole('heading'));

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('goes to the content of the page', () => {
    render(
      <>
        <main tabIndex={-1} />
        <ToastList />
      </>,
    );
    act(() => useToasts.getState().show('errors.server'));
    screen.getByRole('button', { name: 'Close the message' }).focus();

    act(() => useToasts.getState().clear());

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('goes to the first button of the window the message stood in', () => {
    render(<APageWithAQuestion open />);
    act(() =>
      useToasts.getState().show('errors.server', undefined, useToastHost.getState().opening),
    );
    screen.getByRole('button', { name: 'Close the message' }).focus();

    act(() => useToasts.getState().clear());

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('is left where it is when another place has it', () => {
    render(
      <>
        <main tabIndex={-1} />
        <button type="button">Another place</button>
        <ToastList />
      </>,
    );
    act(() => useToasts.getState().show('errors.server'));
    screen.getByRole('button', { name: 'Another place' }).focus();

    act(() => useToasts.getState().clear());

    expect(screen.getByRole('button', { name: 'Another place' })).toHaveFocus();
  });
});
