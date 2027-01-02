import type { Locator, Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './app.ts';
import { problemsOn } from './axe.ts';
import { SHOWCASE_MARK } from './showcase/mark.ts';

const SHOWCASE = 'http://127.0.0.1:4174/';
// The design gives a user 48 by 48 to press and 8 between separate places, more than WCAG 2.2 asks at level AA.
const PLACE_TO_PRESS = 48;
const GAP_BETWEEN = 8;
// The design draws the outline of the keyboard focus solid and 3 px wide.
const FOCUS_OUTLINE = 3;

type Pressable = {
  name: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  // The number of the list of settings the element is a row of, or null.
  list: number | null;
};

// The sizes are measured in the font of the design: before it loads, the words have another width.
async function openTheShowcase(page: Page, sample?: string) {
  await page.goto(sample ? `${SHOWCASE}?sample=${sample}` : SHOWCASE);
  // Not built: its files come one by one, on a slow computer for more than four seconds.
  await expect(page.locator(`[data-showcase="${SHOWCASE_MARK}"]`)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
}

async function pressablesOn(page: Page, within = 'body'): Promise<Pressable[]> {
  return page
    .locator(within)
    .locator('button, a[href], [role="switch"], input, select, textarea')
    .evaluateAll((elements) => {
      const lists: Element[] = [];
      return elements
        .filter((element) => element.checkVisibility())
        .map((element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          const label = element.matches('input, select, textarea')
            ? (element as HTMLInputElement).labels?.[0]?.textContent
            : null;
          const name = element.getAttribute('aria-label') ?? label ?? element.textContent ?? '';
          // A list is a named section, and its rows are the elements right in it; a checkbox is its whole line.
          const row = element.matches('input[type="checkbox"]')
            ? element.parentElement?.parentElement
            : element;
          const parent = row?.parentElement ?? null;
          const inList = parent !== null && parent.matches('section[aria-label]');
          if (inList && !lists.includes(parent)) {
            lists.push(parent);
          }
          return {
            name: name.trim(),
            left,
            top,
            right,
            bottom,
            list: inList ? lists.indexOf(parent) : null,
          };
        });
    });
}

function tooSmall(pressables: Pressable[]): string[] {
  return pressables
    .filter(
      ({ left, top, right, bottom }) =>
        right - left < PLACE_TO_PRESS || bottom - top < PLACE_TO_PRESS,
    )
    .map(({ name }) => name);
}

// Rows of one list touch one under another, as in the design: rows of settings with a line between them, lines with a checkbox without.
function rowsOfOneList(one: Pressable, other: Pressable, down: number): boolean {
  return (
    one.list !== null &&
    one.list === other.list &&
    Math.abs(one.left - other.left) < 0.5 &&
    Math.abs(one.right - other.right) < 0.5 &&
    Math.abs(down) < 0.5
  );
}

// The shortest distance between the edges of two places; half a pixel is left for rounding.
function tooClose(pressables: Pressable[]): string[] {
  const pairs: string[] = [];
  pressables.forEach((one, index) => {
    for (const other of pressables.slice(index + 1)) {
      // Negative both across and down: the two places lie one over the other.
      const across = Math.max(other.left - one.right, one.left - other.right);
      const down = Math.max(other.top - one.bottom, one.top - other.bottom);
      const overlap = across < -0.5 && down < -0.5;
      if (!overlap && rowsOfOneList(one, other, down)) {
        continue;
      }
      if (overlap || Math.hypot(Math.max(0, across), Math.max(0, down)) < GAP_BETWEEN - 0.5) {
        pairs.push(`${one.name} / ${other.name}`);
      }
    }
  });
  return pairs;
}

// A key from the element in the focus until the focus leaves the page or comes back; Enter on the named stops on the way.
async function walkWithKey(page: Page, key: 'Tab' | 'Shift+Tab', pressEnterOn: string[] = []) {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll('[data-walked]')) {
      element.removeAttribute('data-walked');
    }
  });
  const stops: string[] = [];
  const withoutOutline: string[] = [];
  for (let step = 0; step < 100; step += 1) {
    const stop = await page.evaluate((width) => {
      const element = document.activeElement;
      if (!element || element === document.body || element.hasAttribute('data-walked')) {
        return null;
      }
      // Firefox and WebKit put the focus on the open window itself between its last and first place: not a place to press.
      if (element.matches('dialog')) {
        return { window: true, name: '', outlined: true };
      }
      element.setAttribute('data-walked', '');
      // An input has no outline of its own: the frame of its field draws it, one or two steps above.
      const field = element.matches('input, select, textarea');
      const holders = field
        ? [element, element.parentElement, element.parentElement?.parentElement]
        : [element];
      const outlined = holders.some((holder) => {
        if (!holder) {
          return false;
        }
        const style = getComputedStyle(holder);
        return style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= width;
      });
      const label = field ? (element as HTMLInputElement).labels?.[0]?.textContent : null;
      const name = element.getAttribute('aria-label') ?? label ?? element.textContent ?? '';
      return { window: false, name: name.trim(), outlined };
    }, FOCUS_OUTLINE);
    if (!stop) {
      break;
    }
    if (stop.window) {
      await page.keyboard.press(key);
      continue;
    }
    stops.push(stop.name);
    if (!stop.outlined) {
      withoutOutline.push(stop.name);
    }
    if (pressEnterOn.includes(stop.name)) {
      await page.keyboard.press('Enter');
    }
    await page.keyboard.press(key);
  }
  return { stops, withoutOutline };
}

// A function of its own, so the reading of the build is tried on sample texts first.
function carriesTheMark(text: string): boolean {
  return text.includes(SHOWCASE_MARK);
}

test('every element a user presses on the showcase gives at least 48 by 48 px to press, 8 px apart', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.getByRole('button', { name: 'Show an error' }).click();
  await expect(page.getByRole('button', { name: 'Close the message' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Polski' })).toBeVisible();
  // The message stands still over a page that scrolls: it is measured where the page begins, and not over a chance row.
  await page.evaluate(() => window.scrollTo(0, 0));

  const pressables = await pressablesOn(page);

  expect(pressables.length).toBeGreaterThan(15);
  expect(pressables.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['E-mail', 'Password', 'New password', 'Study language']),
  );
  expect(tooSmall(pressables)).toEqual([]);
  expect(tooClose(pressables)).toEqual([]);
});

test('a message with an action stands in the page, and both its buttons are large enough to press', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.getByRole('button', { name: 'Show a message with an action' }).click();
  await expect(page.getByRole('button', { name: 'Return' })).toBeFocused();

  const pressables = await pressablesOn(page);

  expect(pressables.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['Return', 'Close the message']),
  );
  expect(tooSmall(pressables)).toEqual([]);
  expect(tooClose(pressables)).toEqual([]);
  expect(await problemsOn(page)).toEqual([]);
});

test('the check of the size finds a button too low and a button too narrow to press', async ({
  page,
}) => {
  await openTheShowcase(page, 'small-buttons');

  const pressables = await pressablesOn(page);

  expect(tooSmall(pressables)).toEqual(['Too low', 'Too narrow']);
});

test('the check of the gaps finds buttons 4 px apart, touching and overlapping, and checkbox lines touching outside a list', async ({
  page,
}) => {
  await openTheShowcase(page, 'close-buttons');

  const pressables = await pressablesOn(page);

  expect(tooSmall(pressables)).toEqual([]);
  expect(tooClose(pressables)).toEqual([
    'First / Second',
    'Third / Fourth',
    'Fifth / Sixth',
    'Seventh / Eighth',
  ]);
});

test('every element a user reaches with the keyboard shows the focus outline, the close button of an error too', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.keyboard.press('Tab');

  const { stops, withoutOutline } = await walkWithKey(page, 'Tab', ['Show an error']);

  // The close button of the error is the last place of the page: the walk got to the end.
  expect(stops.length).toBeGreaterThan(20);
  expect(stops).toContain('Close the message');
  expect(withoutOutline).toEqual([]);
});

test('the check of the outline finds a button that hides it', async ({ page }) => {
  await openTheShowcase(page, 'hidden-outline');
  await page.keyboard.press('Tab');

  const { stops, withoutOutline } = await walkWithKey(page, 'Tab');

  expect(stops).toEqual(['Shows the outline', 'Hides the outline']);
  expect(withoutOutline).toEqual(['Hides the outline']);
});

test('the cloud shows the name of an icon button under the pointer and hides on Esc', async ({
  page,
}) => {
  await openTheShowcase(page);
  const cloud = page.getByText('Sort by level', { exact: true });
  await page.getByRole('button', { name: 'Sort by level' }).hover();
  await expect(cloud).toBeVisible();

  await page.keyboard.press('Escape');

  await expect(cloud).toBeHidden();
});

test('the cloud shows the name of an icon button that has the focus of the keyboard', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.getByRole('button', { name: 'I teach' }).focus();

  await page.keyboard.press('Tab');

  await expect(page.getByRole('button', { name: 'Sort by level' })).toBeFocused();
  await expect(page.getByText('Sort by level', { exact: true })).toBeVisible();
});

test('a cloud that adds to the name stays inside the screen and is read as the description', async ({
  page,
}) => {
  await openTheShowcase(page);
  const icon = page.getByRole('button', { name: 'Not parsed' });
  const cloud = page.getByText('Not parsed. Parsing took too long.');

  await icon.hover();

  await expect(cloud).toBeVisible();
  const place = (await cloud.boundingBox())!;
  expect(place.x).toBeGreaterThanOrEqual(16);
  expect(place.x + place.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
  await expect(icon).toHaveAccessibleDescription('Not parsed. Parsing took too long.');
});

test('a cloud with no room under its element opens above it, 16 px from every edge of the screen', async ({
  page,
}) => {
  const { width } = page.viewportSize()!;
  // A low window: the element can be brought to its bottom on both sizes of the screen.
  const height = 400;
  await page.setViewportSize({ width, height });
  await openTheShowcase(page);
  const icon = page.getByRole('button', { name: 'Not parsed' });
  const before = (await icon.boundingBox())!;
  await page.evaluate((by) => window.scrollBy(0, by), before.y + before.height - (height - 3));
  const place = (await icon.boundingBox())!;
  // WebKit scrolls by whole pixels, so the icon stands about 3 px above the bottom: no room under it all the same.
  expect(height - (place.y + place.height)).toBeGreaterThanOrEqual(0);
  expect(height - (place.y + place.height)).toBeLessThan(16);

  await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2);

  const cloud = page.getByText('Not parsed. Parsing took too long.');
  await expect(cloud).toBeVisible();
  const box = (await cloud.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(place.y - 4 + 0.5);
  expect(box.y).toBeGreaterThanOrEqual(16);
  expect(box.x).toBeGreaterThanOrEqual(16);
  expect(box.x + box.width).toBeLessThanOrEqual(width - 16);
});

test('an open cloud moves above or under its element as the page scrolls and the window changes, 16 px from every edge', async ({
  page,
}) => {
  const { width } = page.viewportSize()!;
  // A low window: on the computer the element stands 463 px from the top of the page and comes no lower on the screen.
  await page.setViewportSize({ width, height: 400 });
  await openTheShowcase(page);
  const icon = page.getByRole('button', { name: 'Not parsed' });
  const cloud = page.getByText('Not parsed. Parsing took too long.');
  await page.getByRole('button', { name: 'Show a message after an action' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(icon).toBeFocused();
  await expect(cloud).toBeVisible();

  const bringTheBottomOfTheIconTo = async (bottom: number) => {
    const place = (await icon.boundingBox())!;
    await page.evaluate((by) => window.scrollBy(0, by), place.y + place.height - bottom);
  };
  // The cloud moves when the browser tells the page of the scroll, so the check repeats until it holds.
  const expectTheCloud = async (where: 'under' | 'above', height: number) => {
    await expect(async () => {
      const place = (await icon.boundingBox())!;
      const box = (await cloud.boundingBox())!;
      if (where === 'under') {
        expect(box.y).toBeGreaterThanOrEqual(place.y + place.height + 4 - 0.5);
      } else {
        expect(box.y + box.height).toBeLessThanOrEqual(place.y - 4 + 0.5);
      }
      expect(box.y).toBeGreaterThanOrEqual(16 - 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(height - 16 + 0.5);
      expect(box.x).toBeGreaterThanOrEqual(16 - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 16 + 0.5);
    }).toPass();
    await expect(icon).toBeFocused();
  };

  await bringTheBottomOfTheIconTo(300);
  await expectTheCloud('under', 400);

  await bringTheBottomOfTheIconTo(397);
  await expectTheCloud('above', 400);

  await bringTheBottomOfTheIconTo(68);
  await expectTheCloud('under', 400);

  await bringTheBottomOfTheIconTo(300);
  await expectTheCloud('under', 400);
  await page.setViewportSize({ width, height: 303 });
  await expectTheCloud('above', 303);
});

// Opens the sample of a cloud in a block, the keyboard focus on the icon and its cloud open.
async function openTheCloudInABlock(page: Page) {
  await openTheShowcase(page, 'cloud-in-a-block');
  // Firefox puts a block that scrolls into the order of Tab before its content, so the way to the icon is from the button after it.
  await page.getByRole('button', { name: 'Show all' }).focus();
  await page.keyboard.press('Shift+Tab');
  const icon = page.getByRole('button', { name: 'Not parsed' });
  const cloud = page.getByText('Not parsed. Parsing took too long.');
  await expect(icon).toBeFocused();
  await expect(cloud).toBeVisible();
  return { block: page.getByTestId('block'), icon, cloud };
}

// Scrolls the block itself until the icon stands 3 px inside its bottom or its top, and gives the gap the browser left.
async function bringTheIconTo(block: Locator, edge: 'bottom' | 'top'): Promise<number> {
  return block.evaluate((element, edge) => {
    const icon = element.querySelector('[aria-label="Not parsed"]')!;
    const inner = () => {
      const box = element.getBoundingClientRect();
      const top = box.top + element.clientTop;
      return { top, bottom: top + element.clientHeight };
    };
    const place = icon.getBoundingClientRect();
    element.scrollTop +=
      edge === 'bottom' ? place.bottom - (inner().bottom - 3) : place.top - (inner().top + 3);
    const after = icon.getBoundingClientRect();
    return edge === 'bottom' ? inner().bottom - after.bottom : after.top - inner().top;
  }, edge);
}

test('a cloud in a block that scrolls opens above or under its element where the block shows all of it', async ({
  page,
}) => {
  const { block, icon, cloud } = await openTheCloudInABlock(page);
  const expectTheCloud = async (where: 'under' | 'above') => {
    await expect(async () => {
      const place = (await icon.boundingBox())!;
      const box = (await cloud.boundingBox())!;
      const inside = (await block.boundingBox())!;
      if (where === 'under') {
        expect(box.y).toBeGreaterThanOrEqual(place.y + place.height + 4 - 0.5);
      } else {
        expect(box.y + box.height).toBeLessThanOrEqual(place.y - 4 + 0.5);
      }
      expect(box.x).toBeGreaterThanOrEqual(inside.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(inside.x + inside.width + 0.5);
    }).toPass();
    await expect(cloud).toBeInViewport({ ratio: 1 });
    await expect(icon).toBeFocused();
  };

  // WebKit scrolls by whole pixels, so the gap is 3 px give or take 1.
  expect(Math.abs((await bringTheIconTo(block, 'bottom')) - 3)).toBeLessThanOrEqual(1);
  await expectTheCloud('above');

  expect(Math.abs((await bringTheIconTo(block, 'top')) - 3)).toBeLessThanOrEqual(1);
  await expectTheCloud('under');
});

test('a cloud waits unseen while its element is out of the block and shows again when it comes back', async ({
  page,
}) => {
  const { block, icon, cloud } = await openTheCloudInABlock(page);
  const scrollTheBlockBy = (by: number) =>
    block.evaluate((element, by) => {
      element.scrollTop += by;
    }, by);
  const expectTheCloudUnseen = async () => {
    await expect(icon).not.toBeInViewport();
    await expect(cloud).toBeHidden();
    await expect(icon).toBeFocused();
    await expect(icon).toHaveAccessibleDescription('Not parsed. Parsing took too long.');
  };

  // From 3 px inside an edge, 53 px more take the icon, 48 px high, wholly past it.
  await bringTheIconTo(block, 'bottom');
  await expect(cloud).toBeVisible();
  await scrollTheBlockBy(-53);
  await expectTheCloudUnseen();
  await scrollTheBlockBy(53);
  await expect(cloud).toBeVisible();

  await bringTheIconTo(block, 'top');
  await expect(cloud).toBeVisible();
  await scrollTheBlockBy(53);
  await expectTheCloudUnseen();
  await scrollTheBlockBy(-53);
  await expect(cloud).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(cloud).toBeHidden();
  await scrollTheBlockBy(-10);
  // A browser sends the event of a scroll at its next frame, so the check waits two frames.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await expect(cloud).toBeHidden();
});

// Every cloud of the showcase, also one added later: the check finds them itself, by their role.
for (const [where, sample, atLeast] of [
  ['on the showcase', undefined, 5],
  ['in a block that scrolls', 'cloud-in-a-block', 2],
  ['at the edges of the screen', 'clouds-at-the-edges', 8],
] as const) {
  // The element stands at the top of its block or at the bottom: a test for each, so that none comes near the limit of time.
  for (const block of ['start', 'end'] as const) {
    test(`every cloud ${where} is seen whole or hidden together with its element, at the ${block}`, async ({
      page,
    }) => {
      await openTheShowcase(page, sample);
      const owners = page.locator(':has(> [role="tooltip"])');
      const count = await owners.count();
      expect(count).toBeGreaterThanOrEqual(atLeast);

      for (let index = 0; index < count; index += 1) {
        const element = owners.nth(index).locator('button');
        const cloud = owners.nth(index).locator('[role="tooltip"] > span');
        const name = (await element.getAttribute('aria-label')) ?? '';
        const opensByAPress = (await element.getAttribute('aria-expanded')) !== null;
        await element.evaluate((shown, block) => shown.scrollIntoView({ block }), block);
        if (opensByAPress) {
          await element.click();
        } else {
          await element.hover();
        }
        await expect(cloud, name).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await expect(cloud, `${name} after Esc`).toBeHidden();
        await page.mouse.move(0, 0);
      }
    });
  }
}

// The key comes with the very change that shows the cloud, sooner than any user or test could press it.
for (const [how, name, open] of [
  ['under the pointer', 'Sort by the level of the material at the top right', 'hover'],
  ['opened by a press', 'A hint at the top right', 'click'],
] as const) {
  test(`Esc hides a cloud ${how} also at the moment it shows`, async ({ page }) => {
    await openTheShowcase(page, 'clouds-at-the-edges');
    const button = page.getByRole('button', { name });
    const cloud = button.locator('xpath=..').locator('[role="tooltip"]');
    await cloud.evaluate((shown) => {
      const pressed = new MutationObserver(() => {
        if (!shown.hasAttribute('hidden')) {
          pressed.disconnect();
          shown.setAttribute('data-seen', '');
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          );
        }
      });
      pressed.observe(shown, { attributes: true, attributeFilter: ['hidden'] });
    });

    await button[open]();

    await expect(cloud).toHaveAttribute('data-seen');
    await expect(cloud).toBeHidden();
  });
}

test('a hint opened by a press waits unseen while its button is out of the block and shows again', async ({
  page,
}) => {
  await openTheShowcase(page, 'cloud-in-a-block');
  const block = page.getByTestId('block');
  const button = page.getByRole('button', { name: 'About the file' });
  const hint = page.getByText('PDF with selectable text, up to 30 pages and 50 MB');
  await button.click();
  await expect(hint).toBeInViewport({ ratio: 1 });
  const before = await block.evaluate((element) => element.scrollTop);

  await block.evaluate((element) => element.scrollTo(0, 0));

  await expect(button).not.toBeInViewport();
  await expect(hint).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'true');

  await block.evaluate((element, top) => element.scrollTo(0, top), before);

  await expect(hint).toBeInViewport({ ratio: 1 });
});

test('the icon of the current role is pressed: a light fill, a line and an icon of the main colour', async ({
  page,
}) => {
  await openTheShowcase(page);
  const roles = page.getByRole('group', { name: 'Role' }).first();
  const look = (name: string) =>
    roles.getByRole('button', { name }).evaluate((button) => {
      const style = getComputedStyle(button);
      return [style.backgroundColor, style.borderTopColor, style.borderTopWidth, style.color];
    });

  const pressed = await look('Teaching');
  const other = await look('Learning');

  expect(pressed).toEqual(['rgb(239, 246, 255)', 'rgb(35, 72, 122)', '1px', 'rgb(35, 72, 122)']);
  expect(other).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', '1px', 'rgb(71, 85, 105)']);
});

test('the showcase has no accessibility errors, also with both messages and a cloud shown', async ({
  page,
}) => {
  await openTheShowcase(page);
  await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible();
  const atRest = await problemsOn(page);
  await page.getByRole('button', { name: 'Show a message after an action' }).click();
  await page.getByRole('button', { name: 'Show an error' }).click();
  await page.getByRole('button', { name: 'Not parsed' }).hover();
  await expect(page.getByText('Not parsed. Parsing took too long.')).toBeVisible();
  await expect(page.getByText('Letter sent.')).toBeVisible();

  const withStates = await problemsOn(page);

  expect(atRest).toEqual([]);
  expect(withStates).toEqual([]);
});

test('a user chooses an option of the drop-down list', async ({ page }) => {
  await openTheShowcase(page);
  const list = page.getByRole('combobox', { name: 'Study language' });

  await list.selectOption({ label: 'Polski' });

  await expect(list).toHaveValue('pl');
});

test('the open drop-down list follows the design where the browser lets a page style it', async ({
  page,
}) => {
  await openTheShowcase(page);
  const styled = await page.evaluate(() => CSS.supports('appearance', 'base-select'));
  test.skip(!styled, 'This browser draws the open list of a drop-down itself');

  await page.getByRole('combobox', { name: 'Study language' }).click();

  const chosen = page.getByRole('option', { name: 'English' });
  await expect(chosen).toBeVisible();
  const look = await chosen.evaluate((option) => {
    const style = getComputedStyle(option);
    return {
      background: style.backgroundColor,
      color: style.color,
      weight: style.fontWeight,
      height: Math.round(option.getBoundingClientRect().height),
    };
  });
  expect(look).toEqual({
    background: 'rgb(239, 246, 255)',
    color: 'rgb(35, 72, 122)',
    weight: '600',
    height: 48,
  });
});

test('the fields have no accessibility errors, also with errors and a rule under them', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.getByRole('button', { name: 'Check the fields' }).click();
  await expect(page.getByText('Enter the password.')).toBeVisible();
  await page.getByLabel('New password').fill('short');
  await expect(page.getByText('At least 15 characters')).toBeVisible();

  expect(await problemsOn(page)).toEqual([]);
});

// The element with the focus stands outside the open window; the body of the page or no focus at all does not count.
async function focusOutsideTheWindow(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const focused = document.activeElement;
    const window = document.querySelector('dialog[open]');
    return focused !== null && focused !== document.body && !window?.contains(focused);
  });
}

test('the question window puts the focus on Cancel, keeps it inside, closes on Esc and gives it back', async ({
  page,
}) => {
  await openTheShowcase(page);
  const opener = page.getByRole('button', { name: 'Ask before deleting' });
  // From the keyboard: WebKit puts no focus on a button pressed with the mouse, so a window has none to give back.
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete material?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeFocused();
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    expect(await focusOutsideTheWindow(page), key).toBe(false);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

const QUESTION_WINDOWS = [
  { opener: 'Ask before deleting', question: 'Delete material?', places: ['Cancel', 'Delete'] },
  // The button in the content stands over the buttons, so the gap between them is measured as well.
  {
    opener: 'Ask about the rights',
    question: 'Do you have the rights to this material?',
    places: ['Terms', 'Cancel', 'Yes, upload'],
  },
];

for (const { opener, question, places } of QUESTION_WINDOWS) {
  test(`the window "${question}" gives 48 by 48 px to press, 8 px apart`, async ({ page }) => {
    await openTheShowcase(page);
    await page.getByRole('button', { name: opener }).click();
    await expect(page.getByRole('dialog', { name: question })).toBeVisible();

    const pressables = await pressablesOn(page, 'dialog[open]');

    expect(pressables.map(({ name }) => name)).toEqual(places);
    expect(tooSmall(pressables)).toEqual([]);
    expect(tooClose(pressables)).toEqual([]);
  });

  test(`the window "${question}" shows the focus outline on every place to press`, async ({
    page,
  }) => {
    await openTheShowcase(page);
    await page.getByRole('button', { name: opener }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: question })).toBeVisible();

    // From Cancel both ways: Chromium lets the focus out of the window after its last place.
    const forward = await walkWithKey(page, 'Tab');
    await page.keyboard.press('Shift+Tab');
    const backward = await walkWithKey(page, 'Shift+Tab');
    const stops = [...new Set([...forward.stops, ...backward.stops])];
    const buttons: (string | null)[] = [];
    for (const button of await page.getByRole('dialog').getByRole('button').all()) {
      buttons.push(await button.textContent());
    }

    expect(buttons).toEqual(places);
    expect(stops).toEqual(expect.arrayContaining(places));
    expect(places).toEqual(expect.arrayContaining(stops));
    expect([...forward.withoutOutline, ...backward.withoutOutline]).toEqual([]);
  });
}

test('the button Terms in the window about the rights is a row as wide as the window, 48 px high', async ({
  page,
}) => {
  await openTheShowcase(page);
  await page.getByRole('button', { name: 'Ask about the rights' }).click();
  const terms = page.getByRole('dialog').getByRole('button', { name: 'Terms' });

  const row = (await terms.boundingBox())!;
  const content = (await terms.locator('..').boundingBox())!;
  // A press near the right edge of the row is a press on the button, not on the window.
  const pressed = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? null,
    { x: row.x + row.width - 8, y: row.y + row.height / 2 },
  );

  expect(row.width).toBeCloseTo(content.width, 0);
  expect(row.height).toBeGreaterThanOrEqual(PLACE_TO_PRESS);
  expect(pressed).toBe('Terms');
});

test('a long name, address or name of a file breaks inside its card, window, message or the terms', async ({
  page,
}) => {
  await openTheShowcase(page, 'long-texts');
  await page.getByRole('button', { name: 'Show a long message' }).click();
  await expect(page.getByRole('status')).toContainText('deleted');
  await page.getByRole('button', { name: 'Ask about the rights' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  const outside = await page.evaluate(() => {
    const found: string[] = [];
    const within = (inner: DOMRect, outer: DOMRect) =>
      inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5;
    // A text can stand out of its box while the box stays in place and the card hides the rest; widths are whole pixels, 1 px is rounding.
    const textOut = (element: Element) =>
      element instanceof HTMLElement && element.scrollWidth > element.clientWidth + 1;
    const card = document.querySelector('section[aria-label="Account"]')!;
    for (const element of card.querySelectorAll('*')) {
      if (
        !within(element.getBoundingClientRect(), card.getBoundingClientRect()) ||
        textOut(element)
      ) {
        found.push(`the settings: ${element.textContent}`);
      }
    }
    const window = document.querySelector('dialog[open]')!;
    if (window.scrollWidth > window.clientWidth) {
      found.push('the window scrolls sideways');
    }
    for (const element of window.querySelectorAll('*')) {
      if (textOut(element)) {
        found.push(`the window: ${element.textContent}`);
      }
    }
    const terms = document.querySelector('[role="region"]')!;
    for (const element of terms.querySelectorAll('*')) {
      if (
        !within(element.getBoundingClientRect(), terms.getBoundingClientRect()) ||
        textOut(element)
      ) {
        found.push(`the terms: ${element.textContent}`);
      }
    }
    if (terms.scrollWidth > terms.clientWidth) {
      found.push('the terms scroll sideways');
    }
    const screen = new DOMRect(0, 0, document.documentElement.clientWidth, 1);
    for (const element of document.querySelectorAll('h1, [role="status"] p')) {
      if (!within(element.getBoundingClientRect(), screen) || textOut(element)) {
        found.push(`the screen: ${element.textContent}`);
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
      found.push('the page scrolls sideways');
    }
    return found;
  });

  expect(outside).toEqual([]);
});

test('the checkboxes under the terms open only when the text has been scrolled to its end', async ({
  page,
}) => {
  await openTheShowcase(page);
  const agree = page.getByRole('checkbox', { name: 'I agree to the Terms and policy' });
  const terms = page.getByRole('region', { name: 'Terms and policy' });
  await terms.scrollIntoViewIfNeeded();

  await expect(agree).toBeDisabled();
  await terms.evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
  await expect(agree).toBeDisabled();
  await terms.evaluate((element) => element.scrollTo(0, element.scrollHeight));

  await expect(agree).toBeEnabled();
  await expect(page.getByRole('checkbox', { name: 'Statistics' })).toBeEnabled();
  // The box lies over its whole line, so a press anywhere on the line, the words too, ticks it.
  const line = (await agree.boundingBox())!;
  await agree.click({ position: { x: line.width - 8, y: line.height / 2 } });
  await expect(agree).toBeChecked();
});

test('the checkboxes under terms shorter than their box open at once', async ({ page }) => {
  await openTheShowcase(page, 'short-terms');

  await expect(
    page.getByRole('checkbox', { name: 'I agree to the Terms and policy' }),
  ).toBeEnabled();
  await expect(page.getByRole('checkbox', { name: 'Statistics' })).toBeEnabled();
});

test('the terms scroll from the keyboard, and the checkboxes open at the end', async ({ page }) => {
  await openTheShowcase(page);
  const terms = page.getByRole('region', { name: 'Terms and policy' });
  await terms.focus();

  await page.keyboard.press('End');

  await expect(page.getByRole('checkbox', { name: 'Statistics' })).toBeEnabled();
});

test('the showcase has no accessibility errors with a switch on and the question window open', async ({
  page,
}) => {
  await openTheShowcase(page);
  const statistics = page.getByRole('switch', { name: 'Statistics' });
  await statistics.click();
  await expect(statistics).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Ask before deleting' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete material?' })).toBeVisible();

  expect(await problemsOn(page)).toEqual([]);
});

// The content is scrolled first: a place that does not stick to the bottom would move away with it.
async function theMainButtons(page: Page) {
  await openTheShowcase(page);
  const screen = page.getByTestId('screen');
  const area = await screen.evaluate((element) => {
    element.scrollTop = element.scrollHeight / 3;
    const { top } = element.getBoundingClientRect();
    return { top, width: element.clientWidth, bottom: top + element.clientHeight };
  });
  const first = (await page.getByRole('button', { name: 'Upload material' }).boundingBox())!;
  const second = (await page.getByRole('button', { name: 'Invite a student' }).boundingBox())!;
  return { area, first, second };
}

test.describe('a phone 360 px wide', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('the showcase does not scroll sideways', async ({ page }) => {
    await openTheShowcase(page);

    const beyond = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(beyond).toBe(0);
  });

  test('the place of the main button keeps two buttons 52 px high, one above the other, at the bottom of the screen', async ({
    page,
  }) => {
    const { area, first, second } = await theMainButtons(page);

    expect(first.height).toBeCloseTo(52, 0);
    expect(second.height).toBeCloseTo(52, 0);
    expect(first.width).toBeCloseTo(area.width - 2 * 16, 0);
    expect(second.y - (first.y + first.height)).toBeCloseTo(10, 0);
    expect(area.bottom - (second.y + second.height)).toBeCloseTo(14, 0);
  });
});

test.describe('a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the place of the main button keeps the buttons 48 px high, as wide as their words, in a row', async ({
    page,
  }) => {
    const { area, first, second } = await theMainButtons(page);

    expect(first.height).toBeCloseTo(48, 0);
    expect(second.height).toBeCloseTo(48, 0);
    expect(first.width).toBeLessThan(area.width / 2);
    expect(second.y).toBeCloseTo(first.y, 0);
    expect(second.x - (first.x + first.width)).toBeCloseTo(12, 0);
  });
});

test('finds the mark of the showcase in a text that carries it', () => {
  expect(carriesTheMark(`<main data-showcase="${SHOWCASE_MARK}">`)).toBe(true);
  expect(carriesTheMark('<main id="content">')).toBe(false);
});

test('no file of the built application carries the showcase', () => {
  const files = readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

  const withTheMark = files.filter((file) => carriesTheMark(readFileSync(file, 'latin1')));

  expect(files.length).toBeGreaterThan(0);
  expect(withTheMark).toEqual([]);
});

test('the application answers the address of the showcase with the page "Nothing found"', async ({
  page,
}) => {
  await page.goto('/e2e/showcase/');

  await expect(page.getByRole('heading', { level: 1, name: 'Nothing found' })).toBeVisible();
});
