import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

// WCAG 2.1, levels A and AA; the contrast of text is one of the rules of level AA.
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export async function problemsOn(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(RULES).analyze();
  return result.violations.map((violation) => ({
    rule: violation.id,
    where: violation.nodes.map((node) => node.target.join(' ')),
  }));
}
