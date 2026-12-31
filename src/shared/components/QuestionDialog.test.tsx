import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { expect, it, vi } from 'vitest';
import { QuestionDialog } from './QuestionDialog';

function renderTheQuestion(open = true) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const view = render(
    <QuestionDialog
      open={open}
      question="Delete material?"
      subject="Clothes worksheet"
      consequence="It cannot be restored."
      action="Delete"
      variant="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel, view };
}

it('opens with the question as its name and the focus on Cancel', () => {
  renderTheQuestion();

  const dialog = screen.getByRole('dialog', { name: 'Delete material?' });
  expect(dialog).toHaveAttribute('open');
  expect(screen.getByText('Clothes worksheet')).toBeVisible();
  expect(screen.getByText('It cannot be restored.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
});

it('calls the action when a user presses it', async () => {
  const user = userEvent.setup();
  const { onConfirm, onCancel } = renderTheQuestion();

  await user.click(screen.getByRole('button', { name: 'Delete' }));

  expect(onConfirm).toHaveBeenCalledOnce();
  expect(onCancel).not.toHaveBeenCalled();
});

// Each press has the time the test gives it, so a slow machine changes nothing.
function press(element: Element, at: number, { x = 300, detail = 1 } = {}): void {
  const click = createEvent.click(element, { clientX: x, clientY: 200, detail });
  Object.defineProperty(click, 'timeStamp', { value: at });
  fireEvent(element, click);
}

function openByAPress(at: number) {
  const { onConfirm, view } = renderTheQuestion(false);
  press(document.body, at);
  view.rerender(
    <QuestionDialog
      open
      question="Delete material?"
      action="Delete"
      onConfirm={onConfirm}
      onCancel={() => {}}
    />,
  );
  return { onConfirm, action: screen.getByRole('button', { name: 'Delete' }) };
}

it('is not answered by the presses that go on with the one that has opened it', () => {
  const { onConfirm, action } = openByAPress(1000);

  press(action, 1300);
  // The third press of a row is counted from the second one.
  press(action, 1600);
  expect(onConfirm).not.toHaveBeenCalled();

  press(action, 2200);
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  ['at another place', { x: 360 }],
  ['of the keyboard', { detail: 0 }],
])('is answered at once by a press %s', (_, how) => {
  const { onConfirm, action } = openByAPress(1000);

  press(action, 1050, how);

  expect(onConfirm).toHaveBeenCalledOnce();
});

it('calls the cancel when a user presses Cancel', async () => {
  const user = userEvent.setup();
  const { onConfirm, onCancel } = renderTheQuestion();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(onCancel).toHaveBeenCalledOnce();
  expect(onConfirm).not.toHaveBeenCalled();
});

it('calls the cancel on Esc and leaves the closing to the page', () => {
  const { onCancel } = renderTheQuestion();
  const dialog = screen.getByRole('dialog', { name: 'Delete material?' });

  const escape = new Event('cancel', { cancelable: true });
  fireEvent(dialog, escape);

  expect(onCancel).toHaveBeenCalledOnce();
  expect(escape.defaultPrevented).toBe(true);
  expect(dialog).toHaveAttribute('open');
});

it('closes when the page closes it and opens again when the page opens it', () => {
  const { view } = renderTheQuestion();
  const dialog = screen.getByRole('dialog', { name: 'Delete material?' });

  view.rerender(
    <QuestionDialog
      open={false}
      question="Delete material?"
      subject="Clothes worksheet"
      action="Delete"
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
  expect(dialog).not.toHaveAttribute('open');

  view.rerender(
    <QuestionDialog
      open
      question="Delete material?"
      subject="Clothes worksheet"
      action="Delete"
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );
  expect(dialog).toHaveAttribute('open');
});

it('stays closed while the page keeps it closed', () => {
  renderTheQuestion(false);

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows the content under the subject and leaves out what it is not given', () => {
  render(
    <QuestionDialog
      open
      question="Do you have the rights to this material?"
      subject="Clothes worksheet.pdf"
      action="Yes, upload"
      onConfirm={() => {}}
      onCancel={() => {}}
    >
      <a href="/terms">Terms</a>
    </QuestionDialog>,
  );

  expect(screen.getByRole('link', { name: 'Terms' })).toBeVisible();
  expect(screen.getAllByRole('paragraph')).toHaveLength(1);
});

it('says Cancel in the language of the interface', async () => {
  await act(() => i18n.changeLanguage('ru'));
  renderTheQuestion();

  expect(screen.getByRole('button', { name: 'Отмена' })).toBeVisible();
});

it('asks without the line of the subject when it is about the user', () => {
  render(
    <QuestionDialog
      open
      question="Start teaching?"
      consequence="You will get the Teaching role."
      action="Start teaching"
      onConfirm={() => {}}
      onCancel={() => {}}
    />,
  );

  const dialog = screen.getByRole('dialog', { name: 'Start teaching?' });

  expect(dialog.querySelectorAll('p')).toHaveLength(1);
  expect(dialog.querySelector('p')).toHaveTextContent('You will get the Teaching role.');
});

it('keeps the action closed while the server answers and still lets the user cancel', async () => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <QuestionDialog
      open
      question="Leave the group?"
      subject="B1 Evening"
      action="Leaving…"
      variant="danger"
      busy
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );

  const action = screen.getByRole('button', { name: 'Leaving…' });
  expect(action).toBeDisabled();
  await user.click(action);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).toHaveBeenCalledOnce();
});

// jsdom, as Firefox and Safari, leaves the focus on the button of a window that has just closed.
it('gives the focus to the heading of the page when a window that opened by itself closes', () => {
  const page = (open: boolean) => (
    <>
      <h1 tabIndex={-1}>Today</h1>
      <QuestionDialog
        open={open}
        question="Count?"
        action="Save"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    </>
  );
  const { rerender } = render(page(true));
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

  rerender(page(false));

  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it.each([
  ['the heading of the page', false, () => screen.getByRole('heading', { level: 1 })],
  ['a question still open under it', true, () => screen.getByRole('button', { name: 'Cancel' })],
])('gives the focus to %s when it goes without closing', (_, underIt, place) => {
  const theQuestion = (question: string) => (
    <QuestionDialog
      key={question}
      open
      question={question}
      action="Save"
      onConfirm={() => {}}
      onCancel={() => {}}
    />
  );
  const page = (gone: boolean) => (
    <>
      <h1 tabIndex={-1}>Today</h1>
      {underIt ? theQuestion('Start teaching?') : null}
      {gone ? null : theQuestion('Count how you use ILP?')}
    </>
  );
  const { rerender } = render(page(false));
  screen.getAllByRole('button', { name: 'Save' }).at(-1)?.focus();

  rerender(page(true));

  expect(place()).toHaveFocus();
});

it('leaves the focus on the button the window was opened from', () => {
  const page = (open: boolean) => (
    <>
      <h1 tabIndex={-1}>Today</h1>
      <button type="button">Open</button>
      <QuestionDialog
        open={open}
        question="Count?"
        action="Save"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    </>
  );
  const { rerender } = render(page(true));
  // The browser itself gives the focus back as the window closes; jsdom does not.
  const opener = screen.getByRole('button', { name: 'Open' });
  const dialog = screen.getByRole<HTMLDialogElement>('dialog');
  const close = vi.spyOn(dialog, 'close').mockImplementation(() => {
    dialog.removeAttribute('open');
    opener.focus();
  });

  rerender(page(false));

  expect(close).toHaveBeenCalledOnce();
  expect(opener).toHaveFocus();
});
