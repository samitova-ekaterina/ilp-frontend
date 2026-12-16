import * as prettier from 'prettier';
import stylelint from 'stylelint';
import { expect, it } from 'vitest';

// The same settings as the check of the style files, on a style file of a component.
async function rulesBrokenBy(code: string): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: 'src/shared/components/Sample.module.css',
    configFile: 'stylelint.config.js',
  });
  return results.flatMap((result) => result.warnings.map((warning) => warning.rule));
}

it('fails a style value with a name the style values do not have', async () => {
  const rules = await rulesBrokenBy('.sample {\n  gap: var(--space-unknown);\n}\n');

  expect(rules).toEqual(['no-unknown-custom-properties']);
});

it('fails a shadow written as a value', async () => {
  const rules = await rulesBrokenBy('.sample {\n  box-shadow: 0 2px 8px currentcolor;\n}\n');

  expect([...rules].sort()).toEqual([
    'declaration-property-unit-disallowed-list',
    'declaration-property-unit-disallowed-list',
    'scale-unlimited/declaration-strict-value',
  ]);
});

it('passes a space and a shadow taken from the style values', async () => {
  const rules = await rulesBrokenBy(
    '.sample {\n  gap: var(--space-8);\n  box-shadow: var(--shadow-card);\n}\n',
  );

  expect(rules).toEqual([]);
});

it.each([
  [
    'row-gap: 5px',
    ['declaration-property-unit-disallowed-list', 'scale-unlimited/declaration-strict-value'],
  ],
  [
    'border-top-left-radius: 9px',
    ['declaration-property-unit-disallowed-list', 'scale-unlimited/declaration-strict-value'],
  ],
  [
    'font: 700 16px/1.5 Arial',
    ['declaration-property-unit-disallowed-list', 'scale-unlimited/declaration-strict-value'],
  ],
  [
    'color: oklch(40% 0.1 90)',
    ['declaration-property-value-disallowed-list', 'function-disallowed-list'],
  ],
  [
    'padding: min(19px, 30px)',
    [
      'declaration-property-unit-disallowed-list',
      'declaration-property-unit-disallowed-list',
      'declaration-property-value-disallowed-list',
    ],
  ],
  [
    'box-shadow: 0 0 calc(8px) var(--color-primary)',
    ['declaration-property-unit-disallowed-list', 'declaration-property-value-disallowed-list'],
  ],
  ['font-weight: calc(700)', ['declaration-property-value-disallowed-list']],
  ['line-height: calc(24 / 16)', ['declaration-property-value-disallowed-list']],
  [
    'font: calc(700) var(--font-size-text) var(--font-body)',
    ['declaration-property-value-disallowed-list'],
  ],
  [
    'font: var(--font-size-text)/calc(24 / 16) var(--font-body)',
    ['declaration-property-value-disallowed-list'],
  ],
])('fails %s, a value written past the style values', async (declaration, broken) => {
  const rules = await rulesBrokenBy(`.sample {\n  ${declaration};\n}\n`);

  expect([...rules].sort()).toEqual(broken);
});

it('passes a style value that calc() multiplies by a number', async () => {
  const rules = await rulesBrokenBy(
    '.sample {\n  margin: calc(-1 * var(--page-padding-inline));\n}\n',
  );

  expect(rules).toEqual([]);
});

it('passes a calc() of style values also as Prettier writes it on several lines', async () => {
  const filepath = 'src/shared/components/Sample.module.css';
  const oneLine =
    '.sample {\n  padding-bottom: calc(var(--bottom-menu-height) + var(--page-padding-block) + var(--button-height-large));\n}\n';
  const formatted = await prettier.format(oneLine, {
    ...(await prettier.resolveConfig(filepath)),
    filepath,
  });

  expect(formatted).toContain('calc(\n');
  expect(await rulesBrokenBy(oneLine)).toEqual([]);
  expect(await rulesBrokenBy(formatted)).toEqual([]);
});
