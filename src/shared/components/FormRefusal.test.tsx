import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { FormRefusal } from './FormRefusal';

it('shows the refusal of the whole form as a line a screen reader announces at once', () => {
  render(<FormRefusal id="refusal" text="Incorrect e-mail or password." />);

  const line = screen.getByRole('alert');

  expect(line).toHaveTextContent('Incorrect e-mail or password.');
  expect(line).toHaveAttribute('id', 'refusal');
});
