import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { NewPasswordField } from './NewPasswordField';

// The field as a form holds it: the value lives outside the field.
function HeldField({ error, onValue }: { error?: string; onValue?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <NewPasswordField
      label="New password"
      error={error}
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
        onValue?.(event.target.value);
      }}
    />
  );
}

it('shows no rule under a field the user has not typed in', () => {
  render(<HeldField />);

  const input = screen.getByLabelText('New password');

  expect(input).not.toHaveAttribute('aria-describedby');
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAttribute('autocomplete', 'new-password');
});

it('shows the rule as an error from the first character', async () => {
  const user = userEvent.setup();
  render(<HeldField />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a');

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});

it('keeps the rule and stops calling the field invalid when the password is long enough', async () => {
  const user = userEvent.setup();
  render(<HeldField />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a'.repeat(15));

  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});

it('tells that a password is too long', async () => {
  const user = userEvent.setup();
  render(<HeldField />);
  const input = screen.getByLabelText('New password');

  await user.click(input);
  await user.paste('a'.repeat(129));

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('At most 128 characters');
});

it('hides the rule again when the user clears the field', async () => {
  const user = userEvent.setup();
  render(<HeldField />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'ab');
  await user.clear(input);

  expect(input).not.toHaveAttribute('aria-describedby');
});

it('shows a refusal of the server in place of the rule', async () => {
  const user = userEvent.setup();
  render(<HeldField error="This password is too common." />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a'.repeat(15));

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('This password is too common.');
});

it('still tells a form what the user types', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  render(<HeldField onValue={changed} />);

  await user.type(screen.getByLabelText('New password'), 'xy');

  expect(changed).toHaveBeenLastCalledWith('xy');
});

it('hides the rule when the form empties the field', () => {
  const ignore = vi.fn();
  const { rerender } = render(
    <NewPasswordField label="New password" value={'a'.repeat(15)} onChange={ignore} />,
  );
  const input = screen.getByLabelText('New password');
  expect(input).toHaveAccessibleDescription('At least 15 characters');

  rerender(<NewPasswordField label="New password" value="" onChange={ignore} />);

  expect(input).toHaveValue('');
  expect(input).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByText('At least 15 characters')).toBeNull();
});

it('stops calling the field invalid when the form puts in a password long enough', () => {
  const ignore = vi.fn();
  const { rerender } = render(
    <NewPasswordField label="New password" value="ab" onChange={ignore} />,
  );
  const input = screen.getByLabelText('New password');
  expect(input).toHaveAttribute('aria-invalid', 'true');

  rerender(<NewPasswordField label="New password" value={'a'.repeat(18)} onChange={ignore} />);

  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});
