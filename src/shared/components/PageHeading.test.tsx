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
