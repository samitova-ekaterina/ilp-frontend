import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';

function Agreement({ disabled = false, error }: { disabled?: boolean; error?: string }) {
  const [checked, setChecked] = useState(false);
  return (
    <Checkbox
      label="I agree to the Terms and policy"
      checked={checked}
      onChange={setChecked}
      disabled={disabled}
      error={error}
    />
  );
}

it('is ticked and cleared when a user presses its words', async () => {
  const user = userEvent.setup();
  render(<Agreement />);

  const box = screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' });
  await user.click(screen.getByText('I agree to the Terms and policy'));
  expect(box).toBeChecked();
  await user.click(screen.getByText('I agree to the Terms and policy'));

  expect(box).not.toBeChecked();
});

it('is ticked from the keyboard', async () => {
  const user = userEvent.setup();
  render(<Agreement />);

  await user.tab();
  await user.keyboard(' ');

  expect(screen.getByRole('checkbox')).toBeChecked();
});

it('is not ticked while it is unavailable', async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<Checkbox label="Statistics" checked={false} onChange={change} disabled />);

  await user.click(screen.getByText('Statistics'));

  expect(screen.getByRole('checkbox', { name: 'Statistics' })).toBeDisabled();
  expect(change).not.toHaveBeenCalled();
});

it('says its error under it, and the screen reader hears it with the box', () => {
  render(<Agreement error="Read the terms again" />);

  const box = screen.getByRole('checkbox', { name: 'I agree to the Terms and policy' });

  expect(box).toHaveAttribute('aria-invalid', 'true');
  expect(box).toHaveAccessibleDescription('Read the terms again');
});

it('says nothing more when there is no error', () => {
  render(<Agreement />);

  const box = screen.getByRole('checkbox');

  expect(box).not.toHaveAttribute('aria-invalid');
  expect(box).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByText('Read the terms again')).not.toBeInTheDocument();
});
