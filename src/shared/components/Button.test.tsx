import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Button } from './Button';

it.each(['main', 'secondary', 'accent', 'danger'] as const)(
  'does its action when a user presses a button of the kind %s',
  async (variant) => {
    const user = userEvent.setup();
    const action = vi.fn();
    render(
      <Button variant={variant} onClick={action}>
        Save
      </Button>,
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(action).toHaveBeenCalledOnce();
  },
);

it('keeps the focus while it is busy and does nothing when it is pressed', async () => {
  const user = userEvent.setup();
  const pressed = vi.fn();
  const { rerender } = render(
    <Button variant="secondary" onClick={pressed}>
      Show more
    </Button>,
  );
  await user.click(screen.getByRole('button'));
  rerender(
    <Button variant="secondary" busy onClick={pressed}>
      Loading…
    </Button>,
  );

  await user.keyboard('{Enter}');
  await user.click(screen.getByRole('button'));

  expect(screen.getByRole('button')).toHaveFocus();
  expect(screen.getByRole('button')).toHaveAttribute('aria-disabled', 'true');
  expect(pressed).toHaveBeenCalledTimes(1);
});

it('cannot be written as a busy button of a form: a press or Enter would still send the form', () => {
  // @ts-expect-error The types refuse it: a form on its way disables its button.
  const wrong = <Button variant="main" type="submit" busy />;

  expect(wrong).toBeDefined();
});

it('does not send a form it stands in', async () => {
  const user = userEvent.setup();
  const send = vi.fn((event: SubmitEvent) => event.preventDefault());
  render(
    <form onSubmit={(event) => send(event.nativeEvent as SubmitEvent)}>
      <Button variant="secondary" onClick={() => {}}>
        Cancel
      </Button>
    </form>,
  );

  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('type', 'button');
  expect(send).not.toHaveBeenCalled();
});

it('sends the form it stands in when it is the button of the form', async () => {
  const user = userEvent.setup();
  const send = vi.fn((event: SubmitEvent) => event.preventDefault());
  render(
    <form onSubmit={(event) => send(event.nativeEvent as SubmitEvent)}>
      <Button variant="main" type="submit">
        Sign in
      </Button>
    </form>,
  );

  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(send).toHaveBeenCalledOnce();
});

it('does nothing when it cannot be pressed', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(
    <Button variant="main" disabled onClick={action}>
      Uploading…
    </Button>,
  );

  await user.click(screen.getByRole('button', { name: 'Uploading…' }));

  expect(screen.getByRole('button', { name: 'Uploading…' })).toBeDisabled();
  expect(action).not.toHaveBeenCalled();
});
