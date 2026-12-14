import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Button } from './Button';
import { MainActions } from './MainActions';

it('keeps the buttons of the screen together, in their order', () => {
  render(
    <main>
      <p>No lessons yet</p>
      <MainActions>
        <Button variant="accent" onClick={() => {}}>
          Upload material
        </Button>
        <Button variant="main" onClick={() => {}}>
          Invite a student
        </Button>
      </MainActions>
    </main>,
  );

  const place = screen.getByRole('button', { name: 'Invite a student' }).parentElement!;

  expect(
    within(place)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Upload material', 'Invite a student']);
  expect(screen.getByRole('main').lastElementChild).toBe(place);
});
