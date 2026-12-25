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

function Screens({ first }: { first: boolean }) {
  return (
    <>
      <PageHeading note={first ? '1/2' : '2/2'}>Create account</PageHeading>
      <p>
        <a href="#menu">Menu</a>
      </p>
      {first ? <button type="button">Next</button> : <input aria-label="Age" />}
    </>
  );
}

it('takes the focus when what had it has gone with the last screen', () => {
  const { rerender } = render(<Screens first />);
  screen.getByRole('button', { name: 'Next' }).focus();

  rerender(<Screens first={false} />);

  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it('leaves the focus where it is, also when the page changes', () => {
  const { rerender } = render(<Screens first />);
  screen.getByRole('link', { name: 'Menu' }).focus();

  rerender(<Screens first={false} />);

  expect(screen.getByRole('link', { name: 'Menu' })).toHaveFocus();
});

it('does not take the focus of a user who has put it nowhere while the pressed button is still there', () => {
  const { rerender } = render(<Screens first />);
  const next = screen.getByRole('button', { name: 'Next' });
  next.focus();
  next.blur();

  rerender(<Screens first />);

  expect(document.body).toHaveFocus();
});
