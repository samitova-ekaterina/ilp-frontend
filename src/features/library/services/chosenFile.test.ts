import i18n from 'i18next';
import { beforeAll, expect, it } from 'vitest';
import { uploadLimits } from '../../../shared/testing/server';
import {
  anotherFile,
  reasonAboutTheFile,
  refusalOfTheFile,
  refusedFile,
  textOfTheRefusal,
} from './chosenFile';

const pdf = new File(['%PDF'], 'Travel.pdf', { type: 'application/pdf' });
const words = new File(['text'], 'notes.docx');
const large = { ...uploadLimits, maxFileSizeBytes: 3 };
const scan = { reason: 'material.no-text-layer' };

beforeAll(async () => {
  await i18n.loadNamespaces('library');
});

it('makes a new record with a number of its own at each choice, also of the same file', () => {
  const first = anotherFile(null, pdf);
  const second = anotherFile(first, pdf);

  expect(first).toEqual({ file: pdf, number: 1, refused: null });
  expect(second).toEqual({ file: pdf, number: 2, refused: null });
});

it('leaves what was said of a file with that file: the next one starts with nothing', () => {
  const refused = refusedFile(anotherFile(null, pdf), scan);

  expect(refused).toEqual({ file: pdf, number: 1, refused: scan });
  expect(refusalOfTheFile(refused, uploadLimits, false)).toEqual(scan);
  expect(refusalOfTheFile(anotherFile(refused, pdf), uploadLimits, false)).toBeNull();
});

it.each([
  ['no file', null, uploadLimits, null],
  ['a good file', pdf, uploadLimits, null],
  ['a file of another kind', words, uploadLimits, 'material.unreadable-file'],
  ['a large file', pdf, large, 'material.file-too-large'],
  ['a large file while the limits are not known', pdf, undefined, null],
])('looks at %s before the sending', (_, file, limits, reason) => {
  const chosen = file && anotherFile(null, file);

  expect(refusalOfTheFile(chosen, limits, false)).toEqual(reason && { reason });
});

it('leaves a file on its way to the server, whatever the limits say meanwhile', () => {
  expect(refusalOfTheFile(anotherFile(null, pdf), large, true)).toBeNull();
});

it('names the limit known by now before what the server has said of the same file', () => {
  const refused = refusedFile(anotherFile(null, pdf), {
    reason: 'material.too-large-on-the-way',
  });

  expect(refusalOfTheFile(refused, large, false)).toEqual({ reason: 'material.file-too-large' });
});

it.each([
  ['a refusal of the file', { code: 'material.no-text-layer', waitSeconds: null }, scan],
  ['another refusal', { code: 'common.conflict', waitSeconds: null }, null],
  ['a refusal without a reason', { code: null, waitSeconds: null }, null],
  ['a pause, which ends by itself', { code: 'material.no-text-layer', waitSeconds: 60 }, null],
  ['no refusal', null, null],
])('takes for the file only what is said of it: %s', (_, refusal, reason) => {
  expect(reasonAboutTheFile(refusal)).toEqual(reason);
});

it.each([
  [
    { reason: 'material.too-many-pages' },
    'The file has more than 30 pages. Split it and upload the parts.',
  ],
  [{ field: 'missing' }, 'Choose a PDF file'],
  [{ field: 'a-code-not-known-here' }, 'Check this field'],
])('says %o in the words of the form', (refused, text) => {
  const t = i18n.getFixedT(null, ['library', 'common']);

  expect(textOfTheRefusal(refused, t, i18n.getFixedT(null, 'common'), uploadLimits)).toBe(text);
});
