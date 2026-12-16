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
