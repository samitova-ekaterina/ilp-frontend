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
