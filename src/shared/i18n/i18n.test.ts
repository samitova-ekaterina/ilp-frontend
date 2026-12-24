import i18n from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { server } from '../testing/server';
import { bringTheTexts, chooseLanguage, hasTheTexts, languageOfTheUser, startI18n } from './i18n';

afterEach(() => {
  vi.restoreAllMocks();
  // The library asks for every section it has met at each change of the language: one test would answer for another.
  i18n.options.ns = ['common'];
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

// Each test takes a section of its own: the library keeps what has come until the end of the file.
function theFileOf(section: string, answer: () => object | null) {
  const asked: string[] = [];
  server.use(
    http.get(`*/locales/:language/${section}.json`, ({ params }) => {
      asked.push(String(params.language));
      const texts = answer();
      return texts === null
        ? new HttpResponse(null, { status: 404 })
        : HttpResponse.json(texts as Record<string, string>);
    }),
  );
  return asked;
}

it('does not take a section without its texts for a loaded one, and asks for them again next time', async () => {
  let there = false;
  const asked = theFileOf('made-up-one', () => (there ? { title: 'A title' } : null));

  await expect(bringTheTexts('made-up-one')).rejects.toThrow(
    'The interface texts were not loaded: made-up-one',
  );
  expect(hasTheTexts('made-up-one')).toBe(false);

  there = true;
  await expect(bringTheTexts('made-up-one')).resolves.toBeUndefined();
  expect(hasTheTexts('made-up-one')).toBe(true);
  expect(i18n.t('made-up-one:title')).toBe('A title');
  expect(asked).toEqual(['en', 'en']);
});

it('asks for the texts of a section once while they are there', async () => {
  const asked = theFileOf('made-up-two', () => ({ title: 'A title' }));

  await bringTheTexts('made-up-two');
  await bringTheTexts('made-up-two');
  // A file asked for after them has come, so a second question about the first one would have been heard by now.
  theFileOf('made-up-after-two', () => ({ title: 'A title' }));
  await bringTheTexts('made-up-after-two');

  expect(asked).toEqual(['en']);
});

it('asks again for the texts of a language that have not come when the language is chosen again', async () => {
  let there = false;
  server.use(
    http.get('*/locales/ru/made-up-three.json', () =>
      there ? HttpResponse.json({ title: 'Название' }) : new HttpResponse(null, { status: 404 }),
    ),
    http.get('*/locales/en/made-up-three.json', () => HttpResponse.json({ title: 'A title' })),
  );
  await bringTheTexts('made-up-three');

  await chooseLanguage('ru');
  expect(i18n.t('made-up-three:title')).toBe('A title');
  await chooseLanguage('en');
  there = true;
  await chooseLanguage('ru');

  expect(i18n.t('made-up-three:title')).toBe('Название');
});

it('stays in the language of the screen when the English texts have not come', async () => {
  server.use(
    http.get('*/locales/ru/made-up-four.json', () => HttpResponse.json({ title: 'Название' })),
    http.get('*/locales/en/made-up-four.json', () => new HttpResponse(null, { status: 404 })),
  );
  await chooseLanguage('ru');
  await bringTheTexts('made-up-four');

  await chooseLanguage('en');

  expect(i18n.resolvedLanguage).toBe('ru');
  expect(i18n.t('made-up-four:title')).toBe('Название');
  expect(localStorage.getItem('ilp.language')).toBe('en');
});

it('stays in the language of the screen also for a section opened while the English texts were on their way', async () => {
  const answer = anAnswerHeldBack();
  server.use(
    http.get('*/locales/ru/:section.json', () => HttpResponse.json({ title: 'Название' })),
    http.get('*/locales/en/made-up-five.json', async () => {
      await answer.held();
      return HttpResponse.json({ title: 'A title' });
    }),
    http.get('*/locales/en/made-up-six.json', () => new HttpResponse(null, { status: 404 })),
  );
  await chooseLanguage('ru');
  const first = bringTheTexts('made-up-five');
  await vi.waitFor(() => expect(answer.asked()).toBe(1));
  const chosen = chooseLanguage('en');
  const second = bringTheTexts('made-up-six');
  await vi.waitFor(() => expect(i18n.hasResourceBundle('ru', 'made-up-six')).toBe(true));

  answer.letItGo();
  await Promise.all([first, second, chosen]);

  expect(i18n.t('made-up-six:title')).toBe('Название');
});

it('names the chosen language as the one of the user while its texts are on their way, and the shown one after', async () => {
  const answer = anAnswerHeldBack();
  server.use(
    http.get('*/locales/en/made-up-seven.json', () => HttpResponse.json({ title: 'A title' })),
    http.get('*/locales/ru/made-up-seven.json', async () => {
      await answer.held();
      return HttpResponse.json({ title: 'Название' });
    }),
  );
  await bringTheTexts('made-up-seven');

  const chosen = chooseLanguage('ru');
  await vi.waitFor(() => expect(answer.asked()).toBe(1));
  expect(i18n.resolvedLanguage).toBe('en');
  expect(languageOfTheUser()).toBe('ru');

  answer.letItGo();
  await chosen;
  await i18n.changeLanguage('en');
  expect(languageOfTheUser()).toBe('en');
});

it('asks for the texts of a language once, however many times it is chosen', async () => {
  const asked = theFileOf('made-up-eight', () => ({ title: 'A title' }));
  await bringTheTexts('made-up-eight');

  for (const language of ['ru', 'en', 'ru', 'en']) {
    await chooseLanguage(language);
  }
  theFileOf('made-up-after-eight', () => ({ title: 'A title' }));
  await bringTheTexts('made-up-after-eight');

  expect(asked).toEqual(['en', 'ru']);
});

it('goes on to the language chosen last, whatever comes of the one chosen before it', async () => {
  const last = anAnswerHeldBack();
  server.use(
    http.get('*/locales/lt/:section.json', async () => {
      await last.held();
      return HttpResponse.json({ title: 'Pavadinimas' });
    }),
    http.get('*/locales/ru/made-up-nine.json', () => HttpResponse.json({ title: 'Название' })),
    http.get('*/locales/en/made-up-nine.json', () => new HttpResponse(null, { status: 404 })),
  );
  await chooseLanguage('ru');
  await bringTheTexts('made-up-nine');

  const first = chooseLanguage('en');
  const second = chooseLanguage('lt');
  await first;
  expect(languageOfTheUser()).toBe('lt');
  last.letItGo();
  await second;

  expect(i18n.resolvedLanguage).toBe('lt');
  expect(i18n.t('made-up-nine:title')).toBe('Pavadinimas');
});

it('is not turned back by a file of an earlier choice that comes after the later one', async () => {
  const late = anAnswerHeldBack();
  server.use(
    http.get('*/locales/ru/made-up-ten.json', async () => {
      await late.held();
      return HttpResponse.json({ title: 'Название' });
    }),
    http.get('*/locales/en/made-up-ten.json', () => new HttpResponse(null, { status: 404 })),
  );
  await chooseLanguage('ru');
  const opened = bringTheTexts('made-up-ten');
  await vi.waitFor(() => expect(late.asked()).toBeGreaterThan(0));

  const earlier = chooseLanguage('ru');
  await chooseLanguage('en');
  expect(i18n.resolvedLanguage).toBe('en');
  late.letItGo();
  await Promise.allSettled([opened, earlier]);

  expect(i18n.resolvedLanguage).toBe('en');
});
