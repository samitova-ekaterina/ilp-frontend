import { expect, it } from 'vitest';
import { keptReturn, RETURN_PARAMETER } from './returnAddress';

it('keeps only the address to return to, with or without the question mark', () => {
  expect(RETURN_PARAMETER).toBe('from');
  expect(keptReturn('?from=%2Fprofile%2Fname&step=2')).toBe('?from=%2Fprofile%2Fname');
  expect(keptReturn('step=2&from=%2Ftoday')).toBe('?from=%2Ftoday');
});

it('adds nothing when there is no address to return to', () => {
  expect(keptReturn('?step=2')).toBe('');
  expect(keptReturn('')).toBe('');
});
