import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { expect, it } from 'vitest';
import { PasswordField } from './PasswordField';

it('hides the password and offers to show it', () => {
  render(<PasswordField label="Password" />);

  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  expect(screen.getByRole('button', { name: 'Show password' })).toBeVisible();
});

it('shows the password and hides it again, its eye naming what the next press does', async () => {
  const user = userEvent.setup();
  render(<PasswordField label="Password" />);
  const input = screen.getByLabelText('Password');

  await user.type(input, 'correct horse battery');
  await user.click(screen.getByRole('button', { name: 'Show password' }));

  expect(input).toHaveAttribute('type', 'text');
  expect(input).toHaveValue('correct horse battery');
  const hide = screen.getByRole('button', { name: 'Hide password' });
  expect(hide).not.toHaveAttribute('aria-pressed');

  await user.click(hide);

  expect(input).toHaveAttribute('type', 'password');
  expect(screen.getByRole('button', { name: 'Show password' })).toBeVisible();
});

it('does not give a shown password to a spelling service of the browser', () => {
  render(<PasswordField label="Password" />);

  const input = screen.getByLabelText('Password');

  expect(input).toHaveAttribute('spellcheck', 'false');
  expect(input).toHaveAttribute('autocapitalize', 'none');
});

it('lets the browser offer a saved password, and a screen may ask otherwise', () => {
  render(
    <>
      <PasswordField label="Password" />
      <PasswordField label="Current password" autoComplete="off" />
    </>,
  );

  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
  expect(screen.getByLabelText('Current password')).toHaveAttribute('autocomplete', 'off');
});

it('gives its input to the reference of a form and shows an error under the field', () => {
  const reference = createRef<HTMLInputElement>();
  render(<PasswordField label="Password" ref={reference} error="Enter the password." />);

  const input = screen.getByLabelText('Password');

  expect(reference.current).toBe(input);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('Enter the password.');
});
