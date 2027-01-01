import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ListSection } from './ListSection';

it('is open at first and names how many rows it has, also those not on the screen yet', () => {
  render(
    <ListSection title="A1" count={2} countLabel="2 materials">
      <p>Food</p>
    </ListSection>,
  );

  const heading = screen.getByRole('button', { name: 'A1, 2 materials', expanded: true });

  expect(within(heading).getByText('2')).toBeVisible();
  expect(screen.getByRole('heading', { level: 2 })).toContainElement(heading);
  expect(screen.getByRole('region', { name: 'A1, 2 materials' })).toContainElement(
    screen.getByText('Food'),
  );
  expect(document.getElementById(heading.getAttribute('aria-controls')!)).toContainElement(
    screen.getByText('Food'),
  );
});

it('hides its rows at a press and shows them at another one, and tells of both', async () => {
  const user = userEvent.setup();
  const told = vi.fn();
  render(
    <ListSection title="A1" onToggle={told}>
      <p>Food</p>
    </ListSection>,
  );

  await user.click(screen.getByRole('button', { name: 'A1', expanded: true }));
  expect(screen.getByText('Food')).not.toBeVisible();
  expect(screen.getByRole('button', { name: 'A1', expanded: false })).toHaveFocus();

  await user.keyboard('{Enter}');
  expect(screen.getByText('Food')).toBeVisible();
  expect(told.mock.calls).toEqual([[false], [true]]);
});

it('opens folded when it is asked to', () => {
  render(
    <ListSection title="A1" defaultOpen={false}>
      <p>Food</p>
    </ListSection>,
  );

  expect(screen.getByRole('button', { name: 'A1', expanded: false })).toBeVisible();
  expect(screen.getByText('Food')).not.toBeVisible();
});

it('is a plain heading of the asked level where it cannot be folded', () => {
  render(
    <ListSection title="Members" count={0} countLabel="0 students" foldable={false} level={3}>
      <p>Nobody yet</p>
    </ListSection>,
  );

  expect(screen.getByRole('heading', { level: 3, name: 'Members, 0 students' })).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('Nobody yet')).toBeVisible();
});
