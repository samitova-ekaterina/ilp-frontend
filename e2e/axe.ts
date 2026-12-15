import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

// WCAG 2.1, levels A and AA; the contrast of text is one of the rules of level AA.
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const REFLECTED_RELATIONS = [
  'ariaActiveDescendantElement',
  'ariaActionsElements',
  'ariaControlsElements',
  'ariaDescribedByElements',
  'ariaDetailsElements',
  'ariaErrorMessageElements',
  'ariaFlowToElements',
  'ariaLabelledByElements',
  'ariaOwnsElements',
];

export async function problemsOn(page: Page) {
  if (page.context().browser()?.browserType().name() === 'firefox') {
    // Firefox crashes the page when axe reads these after a locator of Playwright has; axe then reads the attributes.
    await page.evaluate((names) => {
      for (const name of names) {
        if (name in Element.prototype) {
          Object.defineProperty(Element.prototype, name, { get: () => null, configurable: true });
        }
      }
    }, REFLECTED_RELATIONS);
  }
  const result = await new AxeBuilder({ page }).withTags(RULES).analyze();
  return result.violations.map((violation) => ({
    rule: violation.id,
    where: violation.nodes.map((node) => node.target.join(' ')),
  }));
}
