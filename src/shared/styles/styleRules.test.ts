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

  expect(rules).toEqual(['scale-unlimited/declaration-strict-value']);
});

it('passes a space and a shadow taken from the style values', async () => {
  const rules = await rulesBrokenBy(
    '.sample {\n  gap: var(--space-8);\n  box-shadow: var(--shadow-card);\n}\n',
  );

  expect(rules).toEqual([]);
});
