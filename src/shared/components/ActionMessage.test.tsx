import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { answered, askOnce, numberOf } from '../services/actions';
import { useToasts } from '../services/toasts';
import { ActionMessage } from './ActionMessage';

// The texts of its section come with the page the message is about.
beforeAll(() => i18n.loadNamespaces('library'));

const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
});

const offer = (onAct = () => {}) =>
  act(() =>
    useToasts.getState().offer({
      says: 'library:places.excluded',
      offers: { label: 'library:places.return', onAct, waitsFor: ['email', 'name'] },
    }),
  );
const offered = () => screen.getByRole('button', { name: 'Return' });

function withAButton() {
  render(
    <main tabIndex={-1}>
      <ActionMessage />
      <button type="button">Of the page</button>
    </main>,
  );
  return userEvent.setup();
}

it('takes no place before there is something to tell', () => {
  const { container } = render(<ActionMessage />);
  expect(container).toBeEmptyDOMElement();
});

it('comes into sight with the focus on its button, which says what has happened', () => {
  withAButton();
  offer();

  expect(screen.getByText('Exercise excluded')).toBeVisible();
  expect(offered()).toHaveFocus();
  expect(offered()).toHaveAccessibleDescription('Exercise excluded');
  expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
});

it('does at the press what it offers, and stays until its page takes it away', async () => {
  const onAct = vi.fn();
  const user = withAButton();
  offer(onAct);

  await user.click(offered());

  expect(onAct).toHaveBeenCalledOnce();
  expect(offered()).toBeVisible();
  act(() => useToasts.getState().offer(null));
  expect(screen.queryByText('Exercise excluded')).toBeNull();
});

it('takes no press of a key held since before it appeared', () => {
  withAButton();
  offer();

  const held = createEvent.keyDown(offered(), { key: 'Enter', repeat: true });
  const pressed = createEvent.keyDown(offered(), { key: 'Enter' });
  fireEvent(offered(), held);
  fireEvent(offered(), pressed);

  expect(held.defaultPrevented).toBe(true);
  expect(pressed.defaultPrevented).toBe(false);
});

it('gives way to the next message, which takes the focus again', async () => {
  const user = withAButton();
  offer();
  await user.click(screen.getByRole('button', { name: 'Of the page' }));

  offer();

  expect(screen.getAllByText('Exercise excluded')).toHaveLength(1);
  expect(offered()).toHaveFocus();
});

it('goes at its closing button, and the focus goes to the content', async () => {
  const user = withAButton();
  offer();

  await user.click(screen.getByRole('button', { name: 'Close the message' }));

  expect(screen.queryByText('Exercise excluded')).toBeNull();
  expect(screen.getByRole('main')).toHaveFocus();
});

it('cannot be pressed while an action it waits for is on its way', async () => {
  const onAct = vi.fn();
  const user = withAButton();
  offer(onAct);
  act(() => void askOnce('name'));

  await user.click(offered());
  expect(offered()).toHaveAttribute('aria-disabled', 'true');
  expect(onAct).not.toHaveBeenCalled();

  act(() => answered('name', numberOf('name')));
  await user.click(offered());
  expect(onAct).toHaveBeenCalledOnce();
});

it('goes with all the other messages when the user changes', () => {
  withAButton();
  offer();
  act(() => useToasts.getState().clear());
  expect(screen.queryByText('Exercise excluded')).toBeNull();
});
