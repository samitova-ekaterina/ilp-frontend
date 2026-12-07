import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LoadingPlaceholder } from './LoadingPlaceholder';

it('tells in words that a page is loading', () => {
  render(<LoadingPlaceholder />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('Loading...');
});

it('keeps the words for a screen reader when it stands in place of a small element', () => {
  render(<LoadingPlaceholder shape="control" />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('Loading...');
});

it('tells in other words that the application is starting when it is asked to', () => {
  render(<LoadingPlaceholder words="starting" />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('The app is starting. This takes a few minutes.');
});
