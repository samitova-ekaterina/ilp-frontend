import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { EmptyText } from './EmptyText';

it('says in a paragraph that the page has nothing to show yet', () => {
  render(<EmptyText>No lessons yet</EmptyText>);

  const text = screen.getByText('No lessons yet');

  expect(text.tagName).toBe('P');
});
