import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { useToasts } from '../services/toasts';
import { ToastList } from './ToastList';

it('shows no message until something has failed', () => {
  render(<ToastList />);

  const list = screen.getByRole('region', { name: 'Messages' });

  expect(list).toBeEmptyDOMElement();
});

it.each([
  ['errors.network', 'No connection. Check your internet connection.'],
  ['errors.server', 'It did not work. Try again in a minute.'],
  ['errors.unexpected', 'It did not work.'],
] as const)('shows the text of the message %s', (message, text) => {
  render(<ToastList />);

  act(() => useToasts.getState().show(message));

  expect(screen.getByRole('alert')).toHaveTextContent(text);
});

it('removes the message a person has closed and leaves the other one', async () => {
  const user = userEvent.setup();
  render(<ToastList />);
  act(() => {
    useToasts.getState().show('errors.network');
    useToasts.getState().show('errors.server');
  });
  const [closeFirst] = screen.getAllByRole('button', { name: 'Close the message' });

  await user.click(closeFirst);

  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toHaveTextContent('It did not work. Try again in a minute.');
});
