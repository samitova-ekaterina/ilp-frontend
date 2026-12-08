import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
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

it('shows a refusal of the server in the words of its reason, with the time to wait', () => {
  render(<ToastList />);

  act(() =>
    useToasts
      .getState()
      .show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 58 }),
  );

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Too many attempts. Try again in 58 seconds.',
  );
});

it('says the time to wait in the language of the interface', async () => {
  render(<ToastList />);
  act(() =>
    useToasts
      .getState()
      .show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 900 }),
  );

  await act(() => i18n.changeLanguage('ru'));

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Слишком много попыток. Попробуйте через 15 минут.',
  );
});
