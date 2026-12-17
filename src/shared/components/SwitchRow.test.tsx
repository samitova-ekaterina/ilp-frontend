import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SwitchRow } from './SwitchRow';

it.each([false, true])(
  'a row that is %s turns the other way when a user presses its words',
  async (on) => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<SwitchRow label="Statistics" on={on} onChange={change} />);

    const row = screen.getByRole('switch', { name: 'Statistics' });
    expect(row).toHaveAttribute('aria-checked', String(on));
    await user.click(screen.getByText('Statistics'));

    expect(change).toHaveBeenCalledExactlyOnceWith(!on);
  },
);

it('turns from the keyboard as a card of its own', async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<SwitchRow label="Lesson work first" on onChange={change} card />);

  screen.getByRole('switch', { name: 'Lesson work first' }).focus();
  await user.keyboard(' ');

  expect(change).toHaveBeenCalledExactlyOnceWith(false);
});

it('keeps its focus and its state while it waits and does not turn when pressed', async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<SwitchRow label="Statistics" on onChange={change} disabled />);

  const row = screen.getByRole('switch', { name: 'Statistics' });
  await user.click(row);
  row.focus();
  await user.keyboard(' ');

  expect(row).toHaveAttribute('aria-disabled', 'true');
  expect(row).toHaveAttribute('aria-checked', 'true');
  expect(row).toHaveFocus();
  expect(change).not.toHaveBeenCalled();
});

it('is not marked as waiting when it can be pressed', () => {
  render(<SwitchRow label="Statistics" on={false} onChange={() => {}} />);

  expect(screen.getByRole('switch', { name: 'Statistics' })).not.toHaveAttribute('aria-disabled');
});
