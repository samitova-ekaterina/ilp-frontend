import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PageHeading, UnderTheHeading } from './PageHeading';

it('puts under the heading what the frame of the page gives it', () => {
  render(
    <UnderTheHeading value={<p>Confirm your e-mail</p>}>
      <PageHeading>Lessons</PageHeading>
    </UnderTheHeading>,
  );

  const heading = screen.getByRole('heading', { level: 1, name: 'Lessons' });
  const line = screen.getByText('Confirm your e-mail');

  expect(heading.nextElementSibling).toBe(line);
});

it('puts nothing under the heading without a frame', () => {
  render(<PageHeading>Lessons</PageHeading>);

  expect(screen.getByRole('heading', { level: 1, name: 'Lessons' }).nextElementSibling).toBeNull();
});

it('puts in one row with the heading what stands at its end, and under the row the line of the frame', () => {
  render(
    <UnderTheHeading value={<p>Confirm your e-mail</p>}>
      <PageHeading aside={<button type="button">Learning</button>}>Today</PageHeading>
    </UnderTheHeading>,
  );

  const heading = screen.getByRole('heading', { level: 1, name: 'Today' });
  const row = heading.parentElement;

  expect(heading.nextElementSibling).toBe(screen.getByRole('button', { name: 'Learning' }));
  expect(row?.nextElementSibling).toBe(screen.getByText('Confirm your e-mail'));
});

it('puts a short text at the end of the line of the heading, under the row the line of the frame', () => {
  render(
    <UnderTheHeading value={<p>Confirm your e-mail</p>}>
      <PageHeading note="1/2">Create account</PageHeading>
    </UnderTheHeading>,
  );

  const heading = screen.getByRole('heading', { level: 1, name: 'Create account' });
  const row = heading.parentElement!;

  expect(row).toHaveTextContent('Create account1/2');
  expect(row.nextElementSibling).toHaveTextContent('Confirm your e-mail');
});
