import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { FormRefusal } from './FormRefusal';

it('shows the refusal of the whole form as a line a screen reader announces at once', () => {
  render(<FormRefusal id="refusal" text="Incorrect e-mail or password." />);

  const line = screen.getByRole('alert');

  expect(line).toHaveTextContent('Incorrect e-mail or password.');
  expect(line).toHaveAttribute('id', 'refusal');
});

it('tells that the form was sent as a quiet line a screen reader reads when it can', () => {
  render(<FormRefusal text="Letter sent." done />);

  const line = screen.getByRole('status');

  expect(line).toHaveTextContent('Letter sent.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('is not read out again with each second of a pause', () => {
  const { rerender } = render(<FormRefusal text="Try again in 9 seconds." />);
  const line = screen.getByRole('alert');
  expect(line).not.toHaveAttribute('aria-live');

  rerender(<FormRefusal text="Try again in 8 seconds." />);

  expect(line).toHaveTextContent('Try again in 8 seconds.');
  expect(line).toHaveAttribute('aria-live', 'off');
});
