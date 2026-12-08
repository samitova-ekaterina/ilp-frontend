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

it('keeps the refusal of the server together with its spare message', () => {
  const { show } = useToasts.getState();
  const refusal = { code: 'auth.too-many-attempts', waitSeconds: 58 };

  show('errors.unexpected', refusal);

  expect(useToasts.getState().toasts).toMatchObject([{ message: 'errors.unexpected', refusal }]);
});

it('shows a refusal with the same reason once and refusals with different reasons one after another', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: 'auth.forbidden', waitSeconds: null });
  show('errors.unexpected', { code: 'auth.forbidden', waitSeconds: null });
  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 58 });
  show('errors.unexpected');

  const reasons = useToasts.getState().toasts.map((toast) => toast.refusal?.code);
  expect(reasons).toEqual(['auth.forbidden', 'auth.too-many-attempts', undefined]);
});

it('keeps one message of a repeated refusal and shows the time to wait of the latest answer', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 12 });
  show('errors.network');
  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 90 });

  expect(useToasts.getState().toasts.map((toast) => toast.refusal)).toEqual([
    { code: 'auth.too-many-attempts', waitSeconds: 90 },
    undefined,
  ]);
});

it('keeps one message of refusals without a reason and shows what the latest answer says', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: null, waitSeconds: 90 });
  show('errors.unexpected');

  expect(useToasts.getState().toasts.map((toast) => toast.refusal)).toEqual([undefined]);
});
