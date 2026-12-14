import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

async function placesOnThePage(page: Page) {
  await page.goto('/lessons');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  const menu = await page.getByRole('navigation', { name: 'Sections' }).boundingBox();
  const content = await page.getByRole('main').boundingBox();
  return { menu: menu!, content: content! };
}

test.describe('a window 767 px wide, one pixel narrower than the boundary', () => {
  test.use({ viewport: { width: 767, height: 800 } });

  test('shows the menu under the content of the page', async ({ page }) => {
    const { menu, content } = await placesOnThePage(page);

    expect(menu.y).toBeGreaterThanOrEqual(content.y + content.height);
    expect(menu.width).toBe(767);
  });
});

test.describe('a window 768 px wide, as wide as the boundary', () => {
  test.use({ viewport: { width: 768, height: 800 } });

  test('shows the menu to the left of the content of the page', async ({ page }) => {
    const { menu, content } = await placesOnThePage(page);

    expect(menu.x + menu.width).toBeLessThanOrEqual(content.x);
    expect(menu.y).toBe(content.y);
  });
});
