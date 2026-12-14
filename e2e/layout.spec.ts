import type { Page } from '@playwright/test';
import { expect, GUEST, test } from './app.ts';

async function placesOnThePage(page: Page) {
  await page.goto('/lessons');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  const menu = await page.getByRole('navigation', { name: 'Sections' }).boundingBox();
  const content = await page.getByRole('main').boundingBox();
  return { menu: menu!, content: content! };
}

// The height the page keeps under the place of the main button of a screen for the menu at the bottom.
async function heightKeptForTheMenu(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.flex = 'none';
    probe.style.height = 'var(--bottom-menu-height)';
    document.querySelector('main')!.append(probe);
    const { height } = probe.getBoundingClientRect();
    probe.remove();
    return height;
  });
}

test.describe('a window 767 px wide, one pixel narrower than the boundary', () => {
  test.use({ viewport: { width: 767, height: 800 } });

  test('shows the menu under the content of the page', async ({ page }) => {
    const { menu, content } = await placesOnThePage(page);

    expect(menu.y).toBeGreaterThanOrEqual(content.y + content.height);
    expect(menu.width).toBe(767);
  });

  test('keeps for the menu at the bottom as much height as the menu takes', async ({ page }) => {
    const { menu } = await placesOnThePage(page);

    const kept = await heightKeptForTheMenu(page);

    expect(kept).toBeCloseTo(menu.height, 0);
  });

  test.describe('a guest', () => {
    test.use({ person: GUEST });

    test('keeps no height for a menu on a page without the menu', async ({ page }) => {
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

      const kept = await heightKeptForTheMenu(page);

      expect(kept).toBe(0);
    });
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
