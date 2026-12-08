import { expect, it } from 'vitest';

// Fails on purpose: this branch only shows that a red pipeline blocks the merge.
it('fails on purpose to show that a red branch cannot be merged', () => {
  expect(1).toBe(2);
});
