import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ErrorMessage } from './ErrorMessage';

it('shows the heading and the advice as a message a screen reader announces', () => {
  render(<ErrorMessage title="This page failed to open" text="Reload the page." />);

  const message = screen.getByRole('alert');

  expect(message).toHaveTextContent('This page failed to open');
  expect(message).toHaveTextContent('Reload the page.');
  expect(screen.getByRole('heading', { level: 1, name: 'This page failed to open' })).toBeVisible();
});

it('shows the heading alone when there is nothing to advise', () => {
  render(<ErrorMessage title="Nothing found" />);

  const message = screen.getByRole('alert');

  expect(message).toHaveTextContent(/^Nothing found$/);
});

it('names the page in the title of the browser tab', async () => {
  render(<ErrorMessage title="No access" />);

  await waitFor(() => expect(document.title).toBe('No access - ILP'));
});

it('offers under the message what the user can do about it', async () => {
  const user = userEvent.setup();
  const tried = vi.fn();
  render(
    <ErrorMessage
      title="This page failed to open"
      reason="No connection. Check your internet connection."
      action={{ label: 'Try again', onAction: tried }}
    />,
  );
  const button = screen.getByRole('button', { name: 'Try again' });

  await user.click(button);

  expect(tried).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).not.toContainElement(button);
});

it('offers nothing when there is nothing to do', () => {
  render(<ErrorMessage title="Nothing found" />);

  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
