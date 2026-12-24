import { readdirSync, readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { NoTextsPage, WORDS_WITHOUT_THE_TEXTS } from './NoTextsPage';

it.each([
  ['ru', 'ru', 'Страница не открылась'],
  ['ru-RU', 'ru', 'Страница не открылась'],
  ['en-GB', 'en', 'This page failed to open'],
  ['pl', 'en', 'This page failed to open'],
])('says in the language %s that the page did not open', (language, spoken, title) => {
  render(<NoTextsPage language={language} />);

  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  expect(screen.getByRole('alert')).toHaveAttribute('lang', spoken);
});

it('keeps the same words as the files of the texts, for every language there is', () => {
  const words = Object.fromEntries(
    readdirSync('public/locales').map((language) => {
      const { errors } = JSON.parse(
        readFileSync(`public/locales/${language}/common.json`, 'utf8'),
      ) as { errors: { page: { title: string; text: string } } };
      return [language, { title: errors.page.title, text: errors.page.text }];
    }),
  );

  expect(WORDS_WITHOUT_THE_TEXTS).toEqual(words);
});
