import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const LOCALES = 'public/locales';
const BASE = 'en';

type Texts = { [name: string]: string | Texts };

function namesIn(texts: Texts, prefix = ''): string[] {
  return Object.entries(texts).flatMap(([name, inner]) =>
    typeof inner === 'string' ? [`${prefix}${name}`] : namesIn(inner, `${prefix}${name}.`),
  );
}

function namesOf(language: string): string[] {
  const folder = join(LOCALES, language);
  return readdirSync(folder)
    .flatMap((file) =>
      namesIn(JSON.parse(readFileSync(join(folder, file), 'utf8')) as Texts, `${file}: `),
    )
    .sort();
}

const otherLanguages = readdirSync(LOCALES).filter((language) => language !== BASE);

it('finds the name of every text, also of a text inside a group', () => {
  const texts: Texts = { title: 'Library', upload: { title: 'Upload', hint: 'A PDF file' } };

  const names = namesIn(texts);

  expect(names).toEqual(['title', 'upload.title', 'upload.hint']);
});

it('has at least one language besides English', () => {
  expect(otherLanguages).not.toEqual([]);
});

it.each(otherLanguages)(
  'has the same set of texts in English and in the language %s',
  (language) => {
    const english = namesOf(BASE);

    const other = namesOf(language);

    expect(other).toEqual(english);
  },
);
