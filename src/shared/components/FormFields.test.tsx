import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PasswordField } from './PasswordField';
import { Select } from './Select';
import { TextField } from './TextField';

// A trial form: the screens with forms come later, and this shows that the fields work with the form libraries.
const rules = z.object({
  email: z.email({ error: 'Enter an e-mail address.' }),
  password: z.string().min(1, { error: 'Enter the password.' }),
  level: z.string().min(1, { error: 'Choose a level.' }),
});

type Values = z.infer<typeof rules>;

function TrialForm({ onSend }: { onSend: (values: Values) => void }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    defaultValues: { email: '', password: '', level: '' },
  });
  return (
    <form noValidate onSubmit={handleSubmit(onSend)}>
      <TextField
        label="E-mail"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register('email')}
      />
      <PasswordField label="Password" error={errors.password?.message} {...register('password')} />
      <Select
        label="Level"
        options={[
          { value: '', label: 'Choose a level' },
          { value: 'A2', label: 'A2' },
          { value: 'B1', label: 'B1' },
        ]}
        error={errors.level?.message}
        {...register('level')}
      />
      <button type="submit">Send</button>
    </form>
  );
}

it('shows the error of every field under that field', async () => {
  const user = userEvent.setup();
  render(<TrialForm onSend={() => {}} />);

  await user.click(screen.getByRole('button', { name: 'Send' }));

  expect(await screen.findByRole('textbox', { name: 'E-mail' })).toHaveAccessibleDescription(
    'Enter an e-mail address.',
  );
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter the password.');
  expect(screen.getByRole('combobox', { name: 'Level' })).toHaveAccessibleDescription(
    'Choose a level.',
  );
});

it('puts the focus into the first field with an error', async () => {
  const user = userEvent.setup();
  render(<TrialForm onSend={() => {}} />);
  await user.type(screen.getByRole('textbox', { name: 'E-mail' }), 'anna@example.com');

  await user.click(screen.getByRole('button', { name: 'Send' }));

  expect(await screen.findByText('Enter the password.')).toBeVisible();
  expect(screen.getByLabelText('Password')).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'E-mail' })).not.toHaveAttribute('aria-invalid');
});

it('sends what the user has given when every field is right', async () => {
  const user = userEvent.setup();
  const send = vi.fn();
  render(<TrialForm onSend={send} />);
  await user.type(screen.getByRole('textbox', { name: 'E-mail' }), 'anna@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Level' }), 'B1');

  await user.click(screen.getByRole('button', { name: 'Send' }));

  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]![0]).toEqual({
    email: 'anna@example.com',
    password: 'correct horse battery',
    level: 'B1',
  });
});
