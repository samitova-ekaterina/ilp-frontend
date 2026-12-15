import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { NewPasswordField } from './NewPasswordField';

it('shows no rule under a field the user has not typed in', () => {
  render(<NewPasswordField label="New password" />);

  const input = screen.getByLabelText('New password');

  expect(input).not.toHaveAttribute('aria-describedby');
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAttribute('autocomplete', 'new-password');
});

it('shows the rule as an error from the first character', async () => {
  const user = userEvent.setup();
  render(<NewPasswordField label="New password" />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a');

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});

it('keeps the rule and stops calling the field invalid when the password is long enough', async () => {
  const user = userEvent.setup();
  render(<NewPasswordField label="New password" />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a'.repeat(15));

  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});

it('tells that a password is too long', async () => {
  const user = userEvent.setup();
  render(<NewPasswordField label="New password" />);
  const input = screen.getByLabelText('New password');

  await user.click(input);
  await user.paste('a'.repeat(129));

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('At most 128 characters');
});

it('hides the rule again when the user clears the field', async () => {
  const user = userEvent.setup();
  render(<NewPasswordField label="New password" />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'ab');
  await user.clear(input);

  expect(input).not.toHaveAttribute('aria-describedby');
});

it('shows a refusal of the server in place of the rule', async () => {
  const user = userEvent.setup();
  render(<NewPasswordField label="New password" error="This password is too common." />);
  const input = screen.getByLabelText('New password');

  await user.type(input, 'a'.repeat(15));

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('This password is too common.');
});

it('still tells a form what the user types', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  render(
    <NewPasswordField label="New password" onChange={(event) => changed(event.target.value)} />,
  );

  await user.type(screen.getByLabelText('New password'), 'xy');

  expect(changed).toHaveBeenLastCalledWith('xy');
});
