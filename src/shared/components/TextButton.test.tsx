import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TextButton } from './TextButton';

it('does its action when a user presses it', async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(<TextButton onClick={action}>I teach</TextButton>);

  await user.click(screen.getByRole('button', { name: 'I teach' }));

  expect(action).toHaveBeenCalledOnce();
});

it('tells a screen reader the language of its words when they are in another language', () => {
  render(
    <TextButton lang="ru" onClick={() => {}}>
      Русский
    </TextButton>,
  );

  const button = screen.getByRole('button', { name: 'Русский' });

  expect(button).toHaveAttribute('lang', 'ru');
  expect(button).toHaveAttribute('type', 'button');
});

it('tells whether what it opens is open, and says nothing of it when it opens nothing', () => {
  const { rerender } = render(<TextButton onClick={() => {}}>Terms</TextButton>);
  const button = screen.getByRole('button', { name: 'Terms' });
  expect(button).not.toHaveAttribute('aria-expanded');

  rerender(
    <TextButton expanded={false} onClick={() => {}}>
      Terms
    </TextButton>,
  );
  expect(button).toHaveAttribute('aria-expanded', 'false');

  rerender(
    <TextButton expanded onClick={() => {}}>
      Terms
    </TextButton>,
  );
  expect(button).toHaveAttribute('aria-expanded', 'true');
});
