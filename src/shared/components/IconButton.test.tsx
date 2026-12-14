import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ArrowDownUp } from 'lucide-react';
import { expect, it, vi } from 'vitest';
import { IconButton } from './IconButton';

it('does its action when a user presses it and is named for a screen reader', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(<IconButton label="Sort by level" icon={ArrowDownUp} onClick={action} />);

  await user.click(screen.getByRole('button', { name: 'Sort by level' }));

  expect(action).toHaveBeenCalledOnce();
});

it('shows its name in a cloud under the pointer and does not read the name twice', async () => {
  const user = userEvent.setup();
  render(<IconButton label="Sort by level" icon={ArrowDownUp} onClick={() => {}} />);
  const button = screen.getByRole('button', { name: 'Sort by level' });

  await user.hover(button);

  expect(screen.getByText('Sort by level')).toBeVisible();
  expect(button).not.toHaveAttribute('aria-describedby');
});

it('tells whether a button that stays on or off is on', () => {
  render(<IconButton label="Show password" icon={ArrowDownUp} onClick={() => {}} pressed />);

  expect(screen.getByRole('button', { name: 'Show password' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

it('does nothing when it cannot be pressed and still shows its name to the keyboard', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(<IconButton label="Sort by level" icon={ArrowDownUp} onClick={action} disabled />);
  const button = screen.getByRole('button', { name: 'Sort by level' });

  await user.tab();
  await user.keyboard('{Enter}');
  await user.click(button);

  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Sort by level')).toBeVisible();
  expect(action).not.toHaveBeenCalled();
});
