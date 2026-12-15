import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// The one window width at which the menu moves from under the page to its left.
const BOUNDARY = '(min-width: 768px)';

const STYLE_FILES = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => join('src', file));

// Every group in parentheses, the inner ones too, each whole with the parentheses inside it.
function groupsIn(query: string): string[] {
  const groups: string[] = [];
  const starts: number[] = [];
  for (let index = 0; index < query.length; index += 1) {
    if (query[index] === '(') {
      starts.push(index);
    } else if (query[index] === ')' && starts.length > 0) {
      groups.push(query.slice(starts.pop(), index + 1));
    }
  }
  return groups;
}

// A group is a condition on the width when the word stands in the group itself, not only in a group inside it.
function isWidthCondition(group: string): boolean {
  let own = group.slice(1, -1);
  while (/\([^()]*\)/.test(own)) {
    own = own.replace(/\([^()]*\)/g, '');
  }
  return own.includes('width');
}

// Every condition on the window width in a media rule, in any of the ways CSS allows to write it.
function widthConditionsIn(css: string): string[] {
  return [...css.matchAll(/@media([^{]*)\{/g)].flatMap(([, query]) =>
    groupsIn(query).filter(isWidthCondition),
  );
}

it.each([
  ['@media (min-width: 1024px) {', ['(min-width: 1024px)']],
  ['@media (min-width: 48rem) {', ['(min-width: 48rem)']],
  ['@media (max-width: 767px) {', ['(max-width: 767px)']],
  ['@media (width >= 768px) {', ['(width >= 768px)']],
  ['@media screen and (min-width: 768px) and (max-width: 90em) {', [BOUNDARY, '(max-width: 90em)']],
  ['@media (prefers-reduced-motion: reduce) {', []],
  ['@media (min-width: calc(700px + 100px)) {', ['(min-width: calc(700px + 100px))']],
  ['@media (not (width < 768px)) {', ['(width < 768px)']],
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
