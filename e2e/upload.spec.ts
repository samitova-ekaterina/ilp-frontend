import { rm, writeFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { everythingHasGone } from './answers.ts';
import {
  everyState,
  expect,
  inABusyBrowser,
  inTheLibrary,
  learner,
  material,
  teacherAndLearner,
  test,
  withTheLibrary,
  withTheToken,
} from './app.ts';
import { problemsOn } from './axe.ts';
import { bob, heldBack } from './twoUsers.ts';

const UPLOAD = '/library/upload';
const PDF = {
  name: 'Clothes worksheet.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF'),
};
const DOCUMENT = {
  name: 'notes.docx',
  mimeType: 'application/msword',
  buffer: Buffer.from('notes'),
};
// As long as a file system lets a name be, with no place to break.
const LONG_NAME = `${'worksheet_'.repeat(20)}.pdf`;

// Playwright catches the window of files only while somebody listens, and does not wait until the browser begins to:
// a quick press could come before that.
test.beforeEach(({ page }) => {
  page.on('filechooser', () => undefined);
});

async function openTheUpload(page: Page) {
  await page.goto(UPLOAD);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toBeVisible();
}

async function choose(page: Page, name: string, file: typeof PDF) {
  const asked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name }).click();
  await (await asked).setFiles(file);
}

async function noScrollToTheSide(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return { scrollWidth, clientWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test('a user chooses a file, changes it and fills the form', async ({ page }) => {
  await openTheUpload(page);
  expect(await problemsOn(page)).toEqual([]);

  await choose(page, 'Choose a file', PDF);

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');

  await choose(page, 'Choose another file', { ...PDF, name: 'Travel.pdf' });

  await expect(page.getByText('Travel.pdf')).toBeVisible();
  await expect(page.getByText(PDF.name)).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await expect(page.getByRole('button', { name: 'Upload', exact: true })).toBeEnabled();
});

test('the same file can be chosen again', async ({ page }) => {
  await openTheUpload(page);
  await choose(page, 'Choose a file', DOCUMENT);
  await expect(page.locator('form').getByRole('alert')).toBeVisible();

  await choose(page, 'Choose another file', DOCUMENT);
  await choose(page, 'Choose another file', PDF);

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
});

test('a file that is not a PDF is refused at once, with one button to choose another', async ({
  page,
}) => {
  await openTheUpload(page);

  await choose(page, 'Choose a file', DOCUMENT);

  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'The file is not a PDF or is damaged. Upload another PDF file.',
  );
  const another = page.getByRole('button', { name: 'Choose another file' });
  await expect(another).toHaveCount(1);
  await expect(another).toBeFocused();
  await expect(page.getByRole('button', { name: 'Upload', exact: true })).toHaveCount(0);
  expect(await problemsOn(page)).toEqual([]);
});

test('an empty form says what is missing, and the lines are seen', async ({ page }) => {
  await openTheUpload(page);

  await page.getByRole('button', { name: 'Upload', exact: true }).click();

  await expect(page.getByText('Choose a PDF file')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Choose the material level')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeFocused();
  expect(await problemsOn(page)).toEqual([]);
});

test('the hint about the file opens over the form with the limits of the server', async ({
  page,
}) => {
  await openTheUpload(page);
  const hint = page.getByText('PDF with selectable text, up to 30 pages and 50 MB');
  await expect(hint).toBeHidden();

  await page.getByRole('button', { name: 'About the file' }).click();

  await expect(hint).toBeInViewport({ ratio: 1 });
  expect(await problemsOn(page)).toEqual([]);

  // The words can be pressed, to select them for example.
  await hint.click();
  await expect(hint).toBeVisible();

  // A press on the form itself closes it, and the hint is not in the way of the list under it.
  await page.getByRole('heading', { level: 1 }).click();
  await expect(hint).toBeHidden();
});

for (const [language, size, best] of [
  ['en', '150%', 'Works best with an English textbook'],
  ['ru', '150%', 'Лучше всего подходит учебник английского'],
  ['ru', '200%', 'Лучше всего подходит учебник английского'],
] as const) {
  test.describe(`on a phone with letters of ${size} in ${language}`, () => {
    test.use({ user: { ...teacherAndLearner, interfaceLanguage: language } });

    test('the hint about the file can be read to its end', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(UPLOAD);
      await expect(page.getByRole('combobox').first()).toBeVisible();
      await page.addStyleTag({ content: `html { font-size: ${size} }` });
      await page.locator('button[aria-expanded]').click();
      const hint = page.getByText(best);

      // The user scrolls the page to the hint, and the hint itself where it is higher than the screen.
      await hint.evaluate((words) => {
        words.scrollIntoView({ block: 'end' });
        words.scrollTop = words.scrollHeight;
      });

      await expect(hint).toBeInViewport({ ratio: 1 });
      const left = await hint.evaluate(
        (words) => words.scrollHeight - words.clientHeight - words.scrollTop,
      );
      expect(left).toBeLessThanOrEqual(1);
    });
  });
}

test('the hint about the file is read to its end from the keyboard in a window enlarged four times', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await openTheUpload(page);
  await page.getByRole('button', { name: 'About the file' }).focus();
  await page.keyboard.press('Enter');
  const hint = page.getByText('Works best with an English textbook');

  await page.keyboard.press('Tab');
  await expect(hint).toBeFocused();
  await page.keyboard.press('End');

  await expect
    .poll(() => hint.evaluate((words) => words.scrollHeight - words.clientHeight - words.scrollTop))
    .toBeLessThanOrEqual(1);
  await expect(hint).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await expect(page.getByRole('button', { name: 'About the file' })).toBeFocused();
});

test('the file and the level stay when the window changes its width', async ({ page }) => {
  await openTheUpload(page);
  await choose(page, 'Choose a file', PDF);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('B1');

  for (const width of [360, 1280, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(page.getByText(PDF.name)).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('B1');
  }
});

for (const interfaceLanguage of ['en', 'ru'] as const) {
  test.describe(`a long name of a file on a screen in "${interfaceLanguage}"`, () => {
    test.use({
      user: { ...teacherAndLearner, interfaceLanguage },
      locale: interfaceLanguage,
    });

    test('breaks inside the form, and the ? stays beside it', async ({ page }) => {
      await page.goto(UPLOAD);
      const button = page.locator('form button').first();
      await expect(button).toBeVisible();
      const asked = page.waitForEvent('filechooser');
      await button.click();
      await (await asked).setFiles({ ...PDF, name: LONG_NAME });

      const name = page.getByText(LONG_NAME);
      await expect(name).toBeVisible();
      await noScrollToTheSide(page);
      const text = (await name.boundingBox())!;
      const hint = (await page.locator('button[aria-expanded]').boundingBox())!;
      expect(text.x + text.width).toBeLessThanOrEqual(hint.x - 8 + 0.5);
      expect(hint.x + hint.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16 + 0.5);
      expect(hint.width).toBeGreaterThanOrEqual(48);
    });
  });
}

test('Back leads to the library', async ({ page }) => {
  await openTheUpload(page);

  await page.getByRole('link', { name: 'Back' }).click();

  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
});

test('the address of the upload opens the same page whatever its letters and its last slash', async ({
  page,
}) => {
  await page.goto('/Library/Upload/');

  await expect(page.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
});

// What a user meets at the middle of each place of the menu: the menu itself, or something drawn over it.
async function coveredPlacesOfTheMenu(page: Page): Promise<string[]> {
  return page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link')
    .evaluateAll((links) =>
      links
        .filter((link) => {
          const { left, top, width, height } = link.getBoundingClientRect();
          const met = document.elementFromPoint(left + width / 2, top + height / 2);
          return !link.contains(met);
        })
        .map((link) => link.textContent ?? ''),
    );
}

// A phone on its side and a small window: the form is higher than the screen and goes under the menu.
for (const [width, height] of [
  [667, 375],
  [360, 420],
]) {
  test(`the form goes under the menu of the sections on a screen ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openTheUpload(page);
    await choose(page, 'Choose a file', PDF);

    for (let top = 0; top <= 400; top += 20) {
      await page.evaluate((top) => window.scrollTo(0, top), top);
      expect(await coveredPlacesOfTheMenu(page), `scrolled by ${top}`).toEqual([]);
    }
  });
}

test('the open hint is drawn over the menu on a very low screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 420 });
  await openTheUpload(page);
  await page.getByRole('button', { name: 'About the file' }).click();
  const hint = page.getByText('PDF with selectable text, up to 30 pages and 50 MB');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(hint).toBeVisible();

  // The window becomes as low as brings the menu under the middle of the hint.
  const { y, height } = (await hint.boundingBox())!;
  const high = (await menu.boundingBox())!.height;
  await page.setViewportSize({ width: 360, height: Math.round(y + height / 2 + high) });

  const met = await hint.evaluate((words) => {
    const box = words.getBoundingClientRect();
    const nav = document.querySelector('nav')!.getBoundingClientRect();
    // Inside the menu and inside the hint, also when the hint goes on under the bottom of the window.
    const [x, y] = [box.left + box.width / 2, nav.top + 4];
    return {
      overlap: box.top < y && box.bottom > y,
      hint: words.contains(document.elementFromPoint(x, y)),
    };
  });
  expect(met).toEqual({ overlap: true, hint: true });
});

test('a file and a level stay chosen in a busy browser', async ({ page }) => {
  await inABusyBrowser(page);
  await openTheUpload(page);

  await choose(page, 'Choose a file', DOCUMENT);
  await expect(page.locator('form').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  await choose(page, 'Choose another file', PDF);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
});

const QUESTION = 'Do you have the rights to this material?';
const question = (page: Page) => page.getByRole('dialog', { name: QUESTION });
const mainButton = (page: Page) => page.locator('form button[type=submit]');

const problemOf = (status: number) => ({
  code: status === 413 ? 'material.file-too-large' : 'prepared',
  requestId: 'prepared',
});

// The server that takes the uploads, or refuses them, and keeps what it has been sent.
async function takeTheUploads(
  page: Page,
  status = 201,
  until: Promise<void> = Promise.resolve(),
  onTaken: () => void = () => {},
) {
  const sent: string[] = [];
  await withTheToken(page);
  await page.route('**/api/v1/materials', async (route) => {
    sent.push(route.request().postDataBuffer()?.toString('latin1') ?? '');
    await until;
    onTaken();
    await route.fulfill({ status, json: status === 201 ? material : problemOf(status) });
  });
  return sent;
}

async function askAboutTheRights(
  page: Page,
  file = PDF,
  press = (button: Locator) => button.click(),
) {
  await openTheUpload(page);
  await choose(page, 'Choose a file', file);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');
  await press(mainButton(page));
  await expect(question(page)).toBeVisible();
}

// The code of a page not opened yet comes when the test lets it: until then the user is on the way to it.
async function holdThePage(page: Page, name: string) {
  const code = heldBack();
  let asked = false;
  await page.route(`**/assets/${name}-*.js`, async (route) => {
    asked = true;
    await code.done;
    await route.continue();
  });
  return { letGo: code.letGo, asked: () => asked };
}

// The history has the next page at once, as after "Forward", while its code is still loading.
async function goesForwardTo(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({ idx: 100, key: 'next', usr: null }, '', to);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

const yes = (page: Page) => page.getByRole('button', { name: 'Yes, upload' });

// Safari gives a pressed button no focus: with the mouse it stands on the content of the page, and not in the window.
for (const [how, press] of [
  ['from the keyboard', (button: Locator) => button.press('Enter')],
  ['with the mouse', (button: Locator) => button.click()],
] as const) {
  test(`a user confirms the rights ${how}, and the file goes with the form to the library`, async ({
    page,
  }) => {
    const materials = [...everyState];
    await withTheLibrary(page, materials);
    // Not in the library before the server has taken the file: the row below can only be of this upload.
    const sent = await takeTheUploads(page, 201, undefined, () =>
      materials.push(
        inTheLibrary('The new one', { level: 'A2', status: 'processing', state: 'queued' }),
      ),
    );
    await askAboutTheRights(page, PDF, press);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(await problemsOn(page)).toEqual([]);

    await press(yes(page));

    // The window closes and the next page opens at the same moment: the user goes on from its heading.
    const library = page.getByRole('heading', { level: 1, name: 'Library' });
    await expect(library).toBeFocused();
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByText('Material uploaded.')).toBeVisible();
    // On a phone the level is the heading over the row, on a computer it stands in the row itself.
    const isPhone = page.viewportSize()!.width < 768;
    const place = isPhone ? page.getByRole('region', { name: /^A2/ }) : page.getByRole('main');
    const row = `The new one, ${isPhone ? '' : 'A2, '}In queue`;
    await expect(place.getByRole('button', { name: row })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('name="file"; filename="Clothes worksheet.pdf"');
    for (const [name, value] of [
      ['level', 'A2'],
      ['studyLanguage', 'en'],
      ['audience', 'students'],
      ['rightsConfirmed', 'true'],
    ]) {
      expect(sent[0]).toContain(`name="${name}"\r\n\r\n${value}\r\n`);
    }
  });
}

test('Cancel and Esc send nothing and give the focus back to the button', async ({ page }) => {
  const sent = await takeTheUploads(page);
  await askAboutTheRights(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toBeHidden();

  // From the keyboard: Safari puts no focus on a button pressed with the mouse, so a window has none to give back.
  await mainButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(question(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(question(page)).toBeHidden();
  await expect(mainButton(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(question(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question(page)).toBeHidden();
  await expect(mainButton(page)).toBeFocused();

  await expect(page.getByText(PDF.name)).toBeVisible();
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
});

test('the terms open in the window, also on a low screen, and the buttons stay in reach', async ({
  page,
}) => {
  await askAboutTheRights(page);
  const terms = page.getByRole('button', { name: 'Terms' });
  const row = (await terms.boundingBox())!;
  const window = (await question(page).boundingBox())!;
  expect(row.height).toBeGreaterThanOrEqual(48);
  expect(row.width).toBeGreaterThan(window.width - 44);

  await terms.click();

  await expect(page.getByRole('region', { name: 'Terms and policy' })).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);

  await page.setViewportSize({ width: 667, height: 320 });
  await yes(page).scrollIntoViewIfNeeded();
  await expect(yes(page)).toBeInViewport({ ratio: 1 });
  await terms.scrollIntoViewIfNeeded();
  await expect(terms).toBeInViewport({ ratio: 1 });
});

test('a long name of a file breaks inside the window about the rights', async ({ page }) => {
  await askAboutTheRights(page, { ...PDF, name: LONG_NAME });

  const window = question(page);
  await expect(window.getByText(LONG_NAME)).toBeVisible();
  const { scrollWidth, clientWidth } = await window.evaluate((dialog) => ({
    scrollWidth: dialog.scrollWidth,
    clientWidth: dialog.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});

test('while the file is on its way the form is closed, and the look has no accessibility errors', async ({
  page,
}) => {
  const answer = heldBack();
  const sent = await takeTheUploads(page, 503, answer.done);
  await askAboutTheRights(page);

  await yes(page).click();

  await expect(mainButton(page)).toHaveText('Uploading…');
  await expect(mainButton(page)).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeDisabled();
  expect(await problemsOn(page)).toEqual([]);

  answer.letGo();

  await expect(mainButton(page)).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await expect(page.getByText(PDF.name)).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('without the network the file waits, says so, and goes when the network is back', async ({
  page,
}) => {
  const sent = await takeTheUploads(page);
  await askAboutTheRights(page);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));

  await yes(page).click();

  await expect(page.getByText('No connection. Check your internet connection.')).toBeVisible();
  await expect(mainButton(page)).toHaveText('Uploading…');
  expect(sent).toHaveLength(0);

  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('a user who goes away and changes the mind while the file waits finds the form open', async ({
  page,
}) => {
  const sent = await takeTheUploads(page);
  const next = await holdThePage(page, 'LessonsPage');
  await askAboutTheRights(page);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await yes(page).click();
  await expect(mainButton(page)).toHaveText('Uploading…');
  await goesForwardTo(page, '/lessons');
  await expect.poll(next.asked).toBe(true);

  await page.goBack();

  await expect(mainButton(page)).toHaveText('Upload');
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await expect(page.getByRole('combobox', { name: 'Material level' })).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
  next.letGo();
});

test('the file that waits does not go for another user who has signed in, and is not shown to him', async ({
  page,
}) => {
  const sent = await takeTheUploads(page);
  await askAboutTheRights(page);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await yes(page).click();
  await expect(mainButton(page)).toHaveText('Uploading…');
  await page.route('**/api/v1/users/me', (route) => route.fulfill({ json: bob }));
  const other = await page.context().newPage();
  await other.goto('/');

  await other.evaluate(() => new BroadcastChannel('ilp.user').postMessage('user-changed'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect(page.getByText(PDF.name)).toHaveCount(0);
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
});

test('the session ends with the answer: the sign-in leads back to the upload', async ({ page }) => {
  await askAboutTheRights(page);
  await withTheToken(page);
  const nobody = { status: 401, json: { code: 'auth.unauthenticated', requestId: 'prepared' } };
  await page.route('**/api/v1/materials', (route) => route.fulfill(nobody));
  await page.route('**/api/v1/users/me', (route) => route.fulfill(nobody));

  await yes(page).click();

  await expect(page).toHaveURL(/\/sign-in\?.*library%2Fupload/);
  await expect(page.getByText('Your session has ended.')).toBeVisible();

  const sent = await takeTheUploads(page);
  await page.route('**/api/v1/sessions', async (route) => {
    await page.route('**/api/v1/users/me', (me) => me.fulfill({ json: teacherAndLearner }));
    await route.fulfill({ status: 201 });
  });
  await page.getByLabel('E-mail').fill('both@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a long secret password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page).toHaveURL(/\/library\/upload$/);
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('');
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
});

for (const [how, status] of [
  ['a success', 201],
  ['a refusal', 413],
] as const) {
  test(`the form opened again is empty and closed until ${how} of the upload before`, async ({
    page,
  }) => {
    const answer = heldBack();
    const sent = await takeTheUploads(page, status, answer.done);
    await askAboutTheRights(page);
    await yes(page).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.getByRole('link', { name: 'Lessons' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();

    await page.goBack();

    const choice = page.getByRole('button', { name: 'Choose a file' });
    const fields = [
      choice,
      page.getByRole('combobox', { name: 'Material level' }),
      page.getByRole('combobox', { name: 'Study language' }),
    ];
    await expect(mainButton(page)).toHaveText('Uploading…');
    for (const field of fields) {
      await expect(field).toBeDisabled();
    }
    await expect(fields[1]).toHaveValue('');
    await expect(page.getByText(PDF.name)).toHaveCount(0);

    answer.letGo();

    await expect(
      page.getByText(status === 201 ? 'Material uploaded.' : /^Upload material: The file is too/),
    ).toBeVisible();
    for (const field of fields) {
      await expect(field).toBeEnabled();
    }
    await expect(mainButton(page)).toHaveText('Upload');
    await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
    expect(sent).toHaveLength(1);
  });
}

for (const order of ['the token is refused', 'the user stays after all'] as const) {
  test(`a user on the way to another page has the form at once when the file does not go again: first ${order}`, async ({
    page,
  }) => {
    const refusal = heldBack();
    let sent = 0;
    await askAboutTheRights(page);
    await withTheToken(page);
    await page.route('**/api/v1/materials', async (route) => {
      sent += 1;
      await refusal.done;
      await route.fulfill({ status: 403, json: { code: 'auth.csrf', requestId: 'prepared' } });
    });
    // A new token never comes: nothing on the screen may wait for it.
    await page.route('**/api/v1/languages', () => {});
    const lessons = await holdThePage(page, 'LessonsPage');
    await yes(page).click();
    await expect.poll(() => sent).toBe(1);
    await goesForwardTo(page, '/lessons');
    await expect.poll(lessons.asked).toBe(true);
    const theTokenIsRefused = async () => {
      const refused = page.waitForResponse('**/api/v1/materials');
      refusal.letGo();
      await refused;
    };

    if (order === 'the token is refused') {
      await theTokenIsRefused();
      await page.goBack();
    } else {
      await page.goBack();
      await theTokenIsRefused();
    }

    await expect(page.getByRole('combobox', { name: 'Material level' })).toBeEnabled();
    await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
    await expect(page.getByText(PDF.name)).toBeVisible();
    await expect(mainButton(page)).toBeEnabled();
    await expect(mainButton(page)).toHaveText('Upload');
    lessons.letGo();
    expect(sent).toBe(1);
  });
}

test('the file is looked at after the wait for the token: a changed one is not sent', async ({
  page,
}, info) => {
  const path = info.outputPath('Travel.pdf');
  await writeFile(path, '%PDF');
  const sent = await takeTheUploads(page);
  await openTheUpload(page);
  const asked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await (await asked).setFiles(path);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');
  await mainButton(page).click();
  const token = heldBack();
  let waits = false;
  await page.context().clearCookies();
  await page.route('**/api/v1/languages', async (route) => {
    waits = true;
    await token.done;
    await withTheToken(page);
    await route.fulfill({ json: [{ code: 'en', name: 'English' }] });
  });
  await yes(page).click();
  await expect.poll(() => waits).toBe(true);

  await rm(path);
  token.letGo();

  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'The file was changed or deleted. Choose it again.',
  );
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
});

test('a file is uploaded once in a busy browser', async ({ page }) => {
  await inABusyBrowser(page);
  const sent = await takeTheUploads(page);
  await askAboutTheRights(page);

  // The second press of a double click falls on the form behind the window, already closed.
  await yes(page).dblclick();

  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  await expect(page.getByText('Material uploaded.')).toBeVisible();
  expect(sent).toHaveLength(1);
});

// The window opens over the main button on a phone on its side, so the second half of a double press falls on it.
test('a double press on "Upload" does not answer the question about the rights', async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  const sent = await takeTheUploads(page);
  await askAboutTheRights(page);
  const confirm = (await yes(page).boundingBox())!;
  await page.getByRole('button', { name: 'Cancel' }).click();
  await mainButton(page).scrollIntoViewIfNeeded();
  const main = (await mainButton(page).boundingBox())!;
  const left = Math.max(confirm.x, main.x);
  const right = Math.min(confirm.x + confirm.width, main.x + main.width);
  const top = Math.max(confirm.y, main.y);
  const bottom = Math.min(confirm.y + confirm.height, main.y + main.height);
  const over = right > left && bottom > top;
  test.skip(!over, 'the window does not open over the button here');

  await page.mouse.dblclick((left + right) / 2, (top + bottom) / 2, { delay: 40 });

  await expect(question(page)).toBeVisible();
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);

  await page.waitForTimeout(500);
  await yes(page).click();
  await expect.poll(() => sent.length).toBe(1);
});

test('the form stays closed after the answer until the library opens', async ({ page }) => {
  const sent = await takeTheUploads(page);
  const library = await holdThePage(page, 'AuthorLibraryPage');
  await askAboutTheRights(page);
  await yes(page).click();
  await expect(page.getByText('Material uploaded.')).toBeVisible();
  await expect.poll(library.asked).toBe(true);

  await expect(mainButton(page)).toHaveText('Uploading…');
  await expect(mainButton(page)).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toBeDisabled();

  // Each change of the page is looked at: the form must not open for a moment before the library.
  await page.evaluate(() => {
    const seen = { open: false };
    Object.assign(window, { theForm: seen });
    new MutationObserver(() => {
      seen.open ||= document.querySelector('form button[type=submit]:enabled') !== null;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  library.letGo();

  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { theForm: object }).theForm)).toEqual({
    open: false,
  });
  expect(sent).toHaveLength(1);
});

test('a user on the way to another page is not taken to the library, and one who stays finds the form empty', async ({
  page,
}) => {
  const answer = heldBack();
  const sent = await takeTheUploads(page, 201, answer.done);
  const next = await holdThePage(page, 'LessonsPage');
  await askAboutTheRights(page);
  await yes(page).click();
  await expect.poll(() => sent.length).toBe(1);
  await goesForwardTo(page, '/lessons');
  await expect.poll(next.asked).toBe(true);

  answer.letGo();
  await expect(page.getByText('Material uploaded.')).toBeVisible();
  await page.goBack();

  await expect(page.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeEnabled();
  await expect(page.getByText(PDF.name)).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('');
  await expect(page).toHaveURL(/\/library\/upload$/);

  await goesForwardTo(page, '/lessons');
  next.letGo();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('a user who leaves before the answer stays on the page chosen', async ({ page }) => {
  const answer = heldBack();
  const sent = await takeTheUploads(page, 201, answer.done);
  const next = await holdThePage(page, 'LessonsPage');
  await askAboutTheRights(page);
  await yes(page).click();
  await expect.poll(() => sent.length).toBe(1);
  await goesForwardTo(page, '/lessons');
  await expect.poll(next.asked).toBe(true);

  answer.letGo();
  await expect(page.getByText('Material uploaded.')).toBeVisible();
  next.letGo();

  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await everythingHasGone(page);
  await expect(page).toHaveURL(/\/lessons$/);
});

test('a refusal is told once, by the form', async ({ page }) => {
  await withTheToken(page);
  await page.route('**/api/v1/materials', (route) =>
    route.fulfill({
      status: 400,
      json: { code: 'material.too-many-pages', requestId: 'prepared' },
    }),
  );
  await askAboutTheRights(page);

  await yes(page).click();

  const reason = page.getByText('The file has more than 30 pages. Split it and upload the parts.');
  await expect(page.locator('form').filter({ has: reason })).toBeVisible();
  const another = page.getByRole('button', { name: 'Choose another file' });
  await expect(another).toHaveCount(1);
  await expect(another).toBeFocused();
  await everythingHasGone(page);
  // A message at the top would be a second telling, in whatever words.
  await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toBeEmpty();
  expect(await problemsOn(page)).toEqual([]);
});

test('a file deleted after the choice is told of at its name, and another one goes', async ({
  page,
}, info) => {
  const path = info.outputPath('Travel.pdf');
  await writeFile(path, '%PDF');
  const sent = await takeTheUploads(page);
  await openTheUpload(page);
  const asked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await (await asked).setFiles(path);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');
  await mainButton(page).click();
  await rm(path);

  await yes(page).click();

  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'The file was changed or deleted. Choose it again.',
  );
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);

  await choose(page, 'Choose another file', PDF);
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await mainButton(page).click();
  await yes(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('a refused role is told at the top, and the form stays filled', async ({ page }) => {
  await withTheToken(page);
  await page.route('**/api/v1/materials', (route) =>
    route.fulfill({ status: 403, json: { code: 'auth.forbidden', requestId: 'prepared' } }),
  );
  await askAboutTheRights(page);

  await yes(page).click();

  const messages = page.getByRole('region', { name: 'Messages' });
  await expect(
    messages.getByText('Uploading is not available in your current role. Refresh the page.'),
  ).toBeVisible();
  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
});

for (const [who, user, home] of [
  ['a teacher with no lessons', teacherAndLearner, '/lessons'],
  ['a learner with nothing to practise', learner, '/today'],
] as const) {
  test.describe(`the empty home page of ${who}`, () => {
    test.use({ user });

    test('has the way to the upload in reach', async ({ page }) => {
      await page.goto(home);
      const upload = page.getByRole('main').getByRole('link', { name: 'Upload material' });
      await expect(upload).toBeInViewport({ ratio: 1 });
      const box = (await upload.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
      expect(await problemsOn(page)).toEqual([]);

      await upload.click();

      await expect(page).toHaveURL(/\/library\/upload$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Upload material');
      await page.getByRole('link', { name: 'Back' }).click();
      // Back is the way of the sections, not of the browser: the page belongs to the library.
      await expect(page).toHaveURL(/\/library$/);
    });
  });
}

test('an upload with no answer is told as not confirmed, and goes again only by a press', async ({
  page,
}) => {
  const sent = await takeTheUploads(page);
  await page.route('**/api/v1/materials', (route) => route.abort(), { times: 1 });
  await askAboutTheRights(page);

  await yes(page).click();

  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'The upload of the file could not be confirmed.',
  );
  await expect(page.getByText('No connection. Check your internet connection.')).toHaveCount(0);
  await everythingHasGone(page);
  expect(sent).toHaveLength(0);
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');

  await mainButton(page).click();
  await yes(page).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  expect(sent).toHaveLength(1);
});
