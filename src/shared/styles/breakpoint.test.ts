import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// The one window width at which the menu moves from under the page to its left.
const BOUNDARY = '(min-width: 768px)';

const STYLE_FILES = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => join('src', file));

// Every condition on the window width in a media rule, in any of the ways CSS allows to write it.
function widthConditionsIn(css: string): string[] {
  return [...css.matchAll(/@media([^{]*)\{/g)].flatMap(([, query]) =>
    [...query.matchAll(/\([^()]*width[^()]*\)/g)].map(([condition]) => condition),
  );
}

it.each([
  ['@media (min-width: 1024px) {', ['(min-width: 1024px)']],
  ['@media (min-width: 48rem) {', ['(min-width: 48rem)']],
  ['@media (max-width: 767px) {', ['(max-width: 767px)']],
  ['@media (width >= 768px) {', ['(width >= 768px)']],
  ['@media screen and (min-width: 768px) and (max-width: 90em) {', [BOUNDARY, '(max-width: 90em)']],
  ['@media (prefers-reduced-motion: reduce) {', []],
])('finds the width conditions of %s', (css, conditions) => {
  const found = widthConditionsIn(css);

  expect(found).toEqual(conditions);
});

it('finds no width condition other than the one boundary in the style files', () => {
  const others = STYLE_FILES.flatMap((file) =>
    widthConditionsIn(readFileSync(file, 'utf8'))
      .filter((condition) => condition !== BOUNDARY)
      .map((condition) => `${file}: ${condition}`),
  );

  expect(others).toEqual([]);
});

it('finds the boundary in the style files', () => {
  const withBoundary = STYLE_FILES.filter((file) =>
    widthConditionsIn(readFileSync(file, 'utf8')).includes(BOUNDARY),
  );

  expect(withBoundary).not.toEqual([]);
});
