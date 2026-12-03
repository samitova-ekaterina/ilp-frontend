import { render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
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
