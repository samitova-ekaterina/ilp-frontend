import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StateMark } from './StateMark';

const KINDS = ['queued', 'parsed', 'approved', 'noExercises', 'notParsed', 'toCheck'] as const;
const signOf = (kind: (typeof KINDS)[number]) =>
  screen.getByRole('img', { name: kind }).querySelector('svg')!;

it('has a sign of its own for each state', () => {
  render(KINDS.map((kind) => <StateMark key={kind} kind={kind} label={kind} />));

  expect(new Set(KINDS.map((kind) => signOf(kind).innerHTML)).size).toBe(KINDS.length);
  // One tick for what is parsed, two for what the learners get.
  expect(signOf('parsed')).toHaveClass('lucide-check');
  expect(signOf('approved')).toHaveClass('lucide-check-check');
  expect(signOf('noExercises')).toHaveClass('lucide-file');
});
