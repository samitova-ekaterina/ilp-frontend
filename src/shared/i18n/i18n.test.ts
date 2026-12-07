import i18n from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { chooseLanguage, startI18n } from './i18n';

afterEach(() => {
  vi.restoreAllMocks();
});

it('shows the interface in the chosen language and remembers its code on the device', async () => {
  await chooseLanguage('ru');

  expect(i18n.resolvedLanguage).toBe('ru');
  expect(localStorage.getItem('ilp.language')).toBe('ru');
});

it('keeps nothing but the code of the language on the device', async () => {
  await chooseLanguage('ru');

  expect(Object.keys(localStorage)).toEqual(['ilp.language']);
});

it('starts in the language remembered on the device', async () => {
  localStorage.setItem('ilp.language', 'ru');

  await startI18n();

  expect(i18n.resolvedLanguage).toBe('ru');
});

it('starts in the language of the browser when nothing is remembered', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('ru-RU');

  await startI18n();

  expect(i18n.resolvedLanguage).toBe('ru');
});

it('starts in English when the language of the browser has no texts', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl-PL');

  await startI18n();

  expect(i18n.resolvedLanguage).toBe('en');
});

it('starts in the language of the browser when the browser refuses to give what it remembers', async () => {
  localStorage.setItem('ilp.language', 'ru');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('The storage is closed.', 'SecurityError');
  });

  await startI18n();

  expect(i18n.resolvedLanguage).toBe('en');
});

it('shows the chosen language also when the browser refuses to remember it', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The storage is full.', 'QuotaExceededError');
  });

  await chooseLanguage('ru');

  expect(i18n.resolvedLanguage).toBe('ru');
});
