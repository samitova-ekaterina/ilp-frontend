import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ListError } from './ListError';

it('announces why the list has not come and offers to try again', async () => {
  const user = userEvent.setup();
  const tried = vi.fn();
  render(<ListError reason="It did not work. Try again in a minute." onTryAgain={tried} />);
  const button = screen.getByRole('button', { name: 'Try again' });

  await user.click(button);

  expect(tried).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent(/^It did not work. Try again in a minute.$/);
  expect(screen.getByRole('alert')).not.toContainElement(button);
  expect(screen.queryByRole('heading')).toBeNull();
});
