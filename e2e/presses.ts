import type { BrowserContext, Locator, Page } from '@playwright/test';

type Seen = { page: number; presses: number };

// Counts the presses the page itself receives, before the application hears of them.
export async function countThePresses(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const seen = { page: performance.timeOrigin, presses: 0 };
    Object.assign(window, { seenPresses: seen });
    window.addEventListener('pointerdown', () => (seen.presses += 1), { capture: true });
  });
}

// Nothing when the press has led to another document, or the page was closed by it.
function seenBy(page: Page): Promise<Seen | null> {
  return page
    .evaluate(() => (window as unknown as { seenPresses?: Seen }).seenPresses ?? null)
    .catch(() => null);
}

async function hasReachedThePage(page: Page, before: Seen | null): Promise<boolean> {
  // The clock of the page may be stopped by its test, so the time is counted here.
  for (let turn = 0; turn < 5; turn += 1) {
    const now = await seenBy(page);
    if (
      before === null ||
      now === null ||
      now.page !== before.page ||
      now.presses > before.presses
    ) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

const TRIES = 3;

// Presses again only when the page has not received the press at all. A press the page has received and the
// application has not answered is never repeated: it is what the tests look for.
export async function pressUntilReceived(
  page: Page,
  press: () => Promise<void>,
  whenLost: () => void,
): Promise<void> {
  for (let tried = 1; tried <= TRIES; tried += 1) {
    const before = await seenBy(page);
    await press();
    if (await hasReachedThePage(page, before)) {
      return;
    }
    whenLost();
  }
  throw new Error(`The page has not received the press, tried ${TRIES} times`);
}

// An error of a press names the line of the test, not this file.
function withoutThisFile(error: unknown): unknown {
  if (error instanceof Error) {
    error.stack = error.stack
      ?.split('\n')
      .filter((line) => !line.includes('presses.ts'))
      .join('\n');
  }
  return error;
}

let repeated = false;
let told: () => void = () => undefined;

// Every click of the tests goes through the one method of Playwright, also in the helpers and in the second tab.
export function repeatThePressesLost(page: Page, whenLost: () => void): void {
  told = whenLost;
  if (repeated) {
    return;
  }
  repeated = true;
  const ofEvery = Object.getPrototypeOf(page.locator('html')) as Locator;
  const click = ofEvery.click;
  ofEvery.click = function (this: Locator, options) {
    const press = () => click.call(this, options);
    // A try presses nothing, and a forced press may meet a disabled button, which hears no press.
    const pressed =
      options?.trial || options?.force
        ? press()
        : pressUntilReceived(this.page(), press, () => told());
    return pressed.catch((error: unknown) => {
      throw withoutThisFile(error);
    });
  };
}
