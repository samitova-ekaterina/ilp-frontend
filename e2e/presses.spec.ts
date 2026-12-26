import { expect, test } from './app.ts';
import { countThePresses, pressUntilReceived } from './presses.ts';

// The page of the tests of the helper is its own: no part of the application takes part in it.
test.beforeEach(async ({ context, page }) => {
  await countThePresses(context);
  await page.route('**/a-page-of-the-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<button>Save</button>' }),
  );
  await page.goto('/a-page-of-the-test');
});

test('a press the page has not received is made again, and is told of', async ({ page }) => {
  let pressed = 0;
  let lost = 0;

  await pressUntilReceived(
    page,
    async () => {
      pressed += 1;
      // The first one gets lost on its way, as in Firefox: the pointer comes, the press does not.
      await (pressed === 1 ? page.getByRole('button').hover() : page.getByRole('button').click());
    },
    () => (lost += 1),
  );

  expect({ pressed, lost }).toEqual({ pressed: 2, lost: 1 });
});

test('a press the page has received is not repeated when nothing follows from it', async ({
  page,
}) => {
  let pressed = 0;

  await pressUntilReceived(
    page,
    async () => {
      pressed += 1;
      await page.getByRole('button').click();
    },
    () => undefined,
  );

  expect(pressed).toBe(1);
});

test('a press that never reaches the page fails the test', async ({ page }) => {
  const pressing = pressUntilReceived(
    page,
    () => page.getByRole('button').hover(),
    () => undefined,
  );

  await expect(pressing).rejects.toThrow('The page has not received the press');
});

test('a press that leads to another document is not repeated', async ({ page }) => {
  let pressed = 0;

  await pressUntilReceived(
    page,
    async () => {
      pressed += 1;
      await page.reload();
    },
    () => undefined,
  );

  expect(pressed).toBe(1);
});
