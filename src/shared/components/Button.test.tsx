import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Button } from './Button';

it('does its action when a person presses it', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(
    <Button variant="main" onClick={action}>
      Save
    </Button>,
  );

  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(action).toHaveBeenCalledOnce();
});

it('does not send a form it stands in', () => {
  render(
    <Button variant="second" onClick={() => {}}>
      Cancel
    </Button>,
  );

  const button = screen.getByRole('button', { name: 'Cancel' });

  expect(button).toHaveAttribute('type', 'button');
});
