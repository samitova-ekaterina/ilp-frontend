import i18n from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { server } from '../testing/server';
import { bringTheTexts, chooseLanguage, hasTheTexts, startI18n } from './i18n';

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

  answer.letItGo();
  await Promise.all([first, second, chosen]);

  expect(i18n.t('made-up-six:title')).toBe('Название');
});
