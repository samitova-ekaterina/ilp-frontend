import { expect, it } from 'vitest';
import { useToasts } from './toasts';

function messages(): string[] {
  return useToasts.getState().toasts.map((toast) => toast.message);
}

it('shows a message', () => {
  const { show } = useToasts.getState();

  show('errors.server');

  expect(messages()).toEqual(['errors.server']);
});

it('shows the same message once, however many times it is asked for', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.network');

  expect(messages()).toEqual(['errors.network']);
});

it('shows different messages one after another', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.unexpected');

  expect(messages()).toEqual(['errors.network', 'errors.unexpected']);
});

it('hides a message by its text and leaves the others', () => {
  const { show, hide } = useToasts.getState();
  show('errors.network');
  show('errors.server');

  hide('errors.network');

  expect(messages()).toEqual(['errors.server']);
});

it('removes the message a person has closed and leaves the others', () => {
  const { show, dismiss } = useToasts.getState();
  show('errors.network');
  show('errors.server');
  const [first] = useToasts.getState().toasts;

  dismiss(first.id);

  expect(messages()).toEqual(['errors.server']);
});

it('gives every message its own identifier', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.server');

  const [first, second] = useToasts.getState().toasts;
  expect(first.id).not.toBe(second.id);
});
