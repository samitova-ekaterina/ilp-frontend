import i18n from 'i18next';
import { expect, it } from 'vitest';
import { problem } from '../testing/server';
import { refusalOf, refusalText, waitPhrase } from './refusals';
import { ApiError } from './request';

it('takes the name of the reason and the time to wait from a refusal of the server', () => {
  const error = new ApiError(429, problem(429, 'auth.too-many-attempts'), undefined, 58);

  const refusal = refusalOf(error);

  expect(refusal).toEqual({ code: 'auth.too-many-attempts', waitSeconds: 58 });
});

it('takes no time to wait from a refusal that names none', () => {
  const error = new ApiError(403, problem(403, 'auth.forbidden'));

  const refusal = refusalOf(error);

  expect(refusal).toEqual({ code: 'auth.forbidden', waitSeconds: null });
});

it('finds no refusal in a failure the server has not described', () => {
  const error = new ApiError(502, null);

  const refusal = refusalOf(error);

  expect(refusal).toBeNull();
});

it('keeps the time to wait of a refusal the server has not described', () => {
  const error = new ApiError(429, null, undefined, 90);

  const refusal = refusalOf(error);

  expect(refusal).toEqual({ code: null, waitSeconds: 90 });
});

it.each([
  [1, 'in 1 second'],
  [58, 'in 58 seconds'],
  [59, 'in 59 seconds'],
  [60, 'in 1 minute'],
  [61, 'in 2 minutes'],
  [120, 'in 2 minutes'],
  [900, 'in 15 minutes'],
])('says a pause of %i seconds in English as "%s"', (seconds, phrase) => {
  const said = waitPhrase(seconds, 'en');

  expect(said).toBe(phrase);
});

it('takes a pause of no seconds for one second: the refusal still has to be seen', () => {
  const error = new ApiError(429, problem(429, 'auth.too-many-attempts'), undefined, 0);

  const refusal = refusalOf(error);

  expect(refusal).toEqual({ code: 'auth.too-many-attempts', waitSeconds: 1 });
});

// No word of these phrases is in the files of interface texts: a new language needs no change of the code.
it.each([
  ['ru', 1, 'через 1 секунду'],
  ['ru', 58, 'через 58 секунд'],
  ['ru', 900, 'через 15 минут'],
  ['be', 58, 'праз 58 секунд'],
  ['pl', 2, 'za 2 sekundy'],
  ['pl', 58, 'za 58 sekund'],
])(
  'says a pause in the language %s in its own word forms: %i seconds',
  (language, seconds, phrase) => {
    const said = waitPhrase(seconds, language);

    expect(said).toBe(phrase);
  },
);

it.each([
  [
    'auth.unauthenticated',
    'Your session has ended. Sign in to continue where you stopped.',
    'Сессия закончилась. Войдите, чтобы продолжить с того же места.',
  ],
  ['auth.invalid-credentials', 'Incorrect e-mail or password.', 'Неверная почта или пароль.'],
  ['auth.too-many-attempts', 'Too many attempts.', 'Слишком много попыток.'],
  ['auth.forbidden', 'No access.', 'Нет доступа.'],
  ['auth.csrf', 'It did not work.', 'Не получилось.'],
])('has a text for the reason %s in English and in Russian', async (code, english, russian) => {
  const inEnglish = refusalText({ code, waitSeconds: null }, i18n.t);
  await i18n.changeLanguage('ru');
  const inRussian = refusalText({ code, waitSeconds: null }, i18n.t);

  expect(inEnglish).toBe(english);
  expect(inRussian).toBe(russian);
});

it('gives the spare text to a reason that has no text of its own', () => {
  const text = refusalText({ code: 'material.not-found', waitSeconds: null }, i18n.t);

  expect(text).toBe('It did not work.');
});

it.each([
  [{ count: 30 }, 'The file has more than 30 pages. Split it and upload the parts.'],
  [{ count: 1 }, 'The file has more than 1 page. Split it and upload the parts.'],
  [{ context: 'no-limit' }, 'The file has too many pages. Split it and upload the parts.'],
])('puts the values given into the text of a reason: %o', (values, text) => {
  const said = refusalText({ code: 'material.too-many-pages', waitSeconds: null }, i18n.t, values);

  expect(said).toBe(text);
});

it('adds the time to wait to the text of a pause', async () => {
  const refusal = { code: 'auth.too-many-attempts', waitSeconds: 58 };

  const inEnglish = refusalText(refusal, i18n.t);
  await i18n.changeLanguage('ru');
  const inRussian = refusalText(refusal, i18n.t);

  expect(inEnglish).toBe('Too many attempts. Try again in 58 seconds.');
  expect(inRussian).toBe('Слишком много попыток. Попробуйте через 58 секунд.');
});

it('adds the time to wait to the spare text when the server names no reason', () => {
  const text = refusalText({ code: null, waitSeconds: 90 }, i18n.t);

  expect(text).toBe('It did not work. Try again in 2 minutes.');
});
