import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { TextField } from './TextField';

it('is named by its name above it and gives the input what a form passes to it', () => {
  render(
    <TextField label="E-mail" type="email" autoComplete="email" name="email" spellCheck={false} />,
  );

  const input = screen.getByRole('textbox', { name: 'E-mail' });

  expect(input).toHaveAttribute('type', 'email');
  expect(input).toHaveAttribute('autocomplete', 'email');
  expect(input).toHaveAttribute('name', 'email');
  expect(input).toHaveAttribute('spellcheck', 'false');
});

it('tells what the user types', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  render(<TextField label="Group name" onChange={(event) => changed(event.target.value)} />);

  await user.type(screen.getByRole('textbox', { name: 'Group name' }), 'B1');

  expect(changed).toHaveBeenLastCalledWith('B1');
});

it('gives its input to the reference of a form', () => {
  const reference = createRef<HTMLInputElement>();
  render(<TextField label="Group name" ref={reference} />);

  expect(reference.current).toBe(screen.getByRole('textbox', { name: 'Group name' }));
});

it('is neither invalid nor described while it has no line under it', () => {
  render(<TextField label="Group name" />);

  const input = screen.getByRole('textbox', { name: 'Group name' });

  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).not.toHaveAttribute('aria-describedby');
});

it('shows an error under the field and gives it to a screen reader', () => {
  render(<TextField label="E-mail" error="Enter an e-mail address." />);

  const input = screen.getByRole('textbox', { name: 'E-mail' });

  expect(screen.getByText('Enter an e-mail address.')).toBeVisible();
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('Enter an e-mail address.');
});

it('shows a line that is not an error without calling the field invalid', () => {
  render(<TextField label="Password" note={{ kind: 'correct', text: 'At least 15 characters' }} />);

  const input = screen.getByRole('textbox', { name: 'Password' });

  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAccessibleDescription('At least 15 characters');
});

it('shows an error rather than another line', () => {
  render(
    <TextField
      label="Password"
      error="This password is too common."
      note={{ kind: 'correct', text: 'At least 15 characters' }}
    />,
  );

  expect(screen.getByRole('textbox', { name: 'Password' })).toHaveAccessibleDescription(
    'This password is too common.',
  );
  expect(screen.queryByText('At least 15 characters')).not.toBeInTheDocument();
});

it('keeps a button inside the field', () => {
  render(
    <TextField
      label="Password"
      end={
        <button type="button" aria-label="Show password">
          *
        </button>
      }
    />,
  );

  expect(screen.getByRole('button', { name: 'Show password' })).toBeVisible();
});

it('is marked invalid by a line under another field that is about it too, as a refused sign-in', () => {
  render(
    <>
      <TextField label="E-mail" markedBy="refusal" />
      <p id="refusal">Incorrect e-mail or password.</p>
    </>,
  );

  const input = screen.getByRole('textbox', { name: 'E-mail' });

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('Incorrect e-mail or password.');
});

it('is described by its own error and by the line about it', () => {
  render(
    <>
      <TextField label="E-mail" error="Enter an e-mail address" markedBy="refusal" />
      <p id="refusal">Incorrect e-mail or password.</p>
    </>,
  );

  const input = screen.getByRole('textbox', { name: 'E-mail' });

  expect(input).toHaveAccessibleDescription(
    'Enter an e-mail address Incorrect e-mail or password.',
  );
});
