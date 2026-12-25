import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

// The rule of eslint.config.js that lets a file take only the texts its page waits for.
const eslint = new ESLint();

async function isRefused(filePath: string, code: string): Promise<boolean> {
  const [{ messages }] = await eslint.lintText(code, { filePath });
  return messages.some(
    ({ ruleId, message }) => ruleId === 'no-restricted-syntax' && /of these sections/.test(message),
  );
}

const LESSONS = 'src/features/lessons/pages/AnyPage.ts';
const SHARED = 'src/shared/components/anything.ts';

it.each([
  [LESSONS, "useTranslation('profile');"],
  [LESSONS, "useTranslation(['lessons', 'profile']);"],
  [LESSONS, "t('profile:rows.name');"],
  [LESSONS, "t(['title', 'profile:rows.name']);"],
  [LESSONS, 't(`profile:rows.${row}`);'],
  [LESSONS, "common('profile:rows.name');"],
  [LESSONS, "t('rows.name', { ns: 'profile' });"],
  [SHARED, "useTranslation('profile');"],
  [SHARED, "t('profile:rows.name');"],
  [SHARED, "common('profile:rows.name');"],
  [SHARED, 't(`profile:rows.${row}`);'],
])('in %s refuses %s', async (file, code) => {
  expect(await isRefused(file, code)).toBe(true);
});

it.each([
  [LESSONS, "useTranslation(['lessons', 'common']);"],
  [LESSONS, "t('title');"],
  [LESSONS, "t('lessons:title');"],
  [LESSONS, "t('common:save');"],
  [LESSONS, "t('save', { ns: 'common' });"],
  [LESSONS, 't(`common:busy.${what}`);'],
  [LESSONS, "t('title', { name: 'a profile: mine' });"],
  [SHARED, "t('common:save');"],
  // A message on its way to the one who shows it.
  [SHARED, "showDone('profile:saved.name');"],
])('in %s lets %s', async (file, code) => {
  expect(await isRefused(file, code)).toBe(false);
});
