import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { HintButton } from './HintButton';

function renderTheHint() {
  // The frame of a page takes the focus of a press on words, so the hint stands in one here as well.
  render(
    <main tabIndex={-1}>
      <HintButton label="About the file" text="PDF with selectable text" />
      <button type="button">Next</button>
      <p>Words around</p>
    </main>,
  );
  return {
    user: userEvent.setup(),
    button: screen.getByRole('button', { name: 'About the file' }),
    hint: screen.getByText('PDF with selectable text'),
  };
}

it('shows its hint after a press and hides it after another one', async () => {
  const { user, button, hint } = renderTheHint();
  expect(button).toHaveAttribute('aria-expanded', 'false');

  await user.click(button);

  expect(hint).toBeVisible();
  expect(button).toHaveAttribute('aria-expanded', 'true');

  await user.click(button);

  expect(hint).not.toBeVisible();
  expect(button).toHaveAttribute('aria-expanded', 'false');
});

it.each(['{Enter}', ' '])('shows and hides its hint with the key "%s"', async (key) => {
  const { user, hint } = renderTheHint();
  await user.tab();

  await user.keyboard(key);
  expect(hint).toBeVisible();

  await user.keyboard(key);
  expect(hint).not.toBeVisible();
});

it('does not show its hint under the pointer or with the focus of the keyboard alone', async () => {
  const { user, button, hint } = renderTheHint();

  await user.hover(button);
  expect(hint).not.toBeVisible();

  await user.tab();
  expect(button).toHaveFocus();
  expect(hint).not.toBeVisible();
});

it('keeps its hint while the pointer leaves the button', async () => {
  const { user, button, hint } = renderTheHint();
  await user.click(button);

  await user.unhover(button);

  expect(hint).toBeVisible();
});

it('hides its hint on Esc, leaves the focus on the button and shows it again after a press', async () => {
  const { user, button, hint } = renderTheHint();
  await user.click(button);

  await user.keyboard('{Escape}');

  expect(hint).not.toBeVisible();
  expect(button).toHaveFocus();

  await user.click(button);
  expect(hint).toBeVisible();
});

it('hides its hint after a press elsewhere, but not on the hint itself', async () => {
  const { user, button, hint } = renderTheHint();
  await user.click(button);

  await user.click(hint);
  expect(screen.getByRole('main')).toHaveFocus();
  expect(hint).toBeVisible();

  await user.click(screen.getByText('Words around'));
  expect(hint).not.toBeVisible();
});

it('hides its hint when the keyboard goes on to the next place', async () => {
  const { user, hint } = renderTheHint();
  await user.tab();
  await user.keyboard('{Enter}');

  await user.tab();

  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  expect(hint).not.toBeVisible();
});

it('gives its hint to a screen reader as the description, also while it is hidden', () => {
  const { button } = renderTheHint();

  expect(button).toHaveAccessibleDescription('PDF with selectable text');
});

it('hides its hint after a press on an empty place of the page', async () => {
  const { user, button, hint } = renderTheHint();
  await user.click(button);

  await user.click(screen.getByRole('main'));

  expect(hint).not.toBeVisible();
});

// Safari gives no focus to a button pressed with the mouse: the press moves the focus to the page around it.
it('hides its hint after a press that takes the focus away from its button', async () => {
  const { user, button, hint } = renderTheHint();
  await user.tab();
  await user.keyboard('{Enter}');

  act(() => screen.getByRole('main').focus());
  expect(hint).toBeVisible();
  fireEvent.click(button);

  expect(hint).not.toBeVisible();
});
