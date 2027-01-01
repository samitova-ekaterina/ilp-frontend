import { expect, it } from 'vitest';
import { uploadLimits } from '../../../shared/testing/server';
import { fileFault } from './fileCheck';

const LIMIT = uploadLimits.maxFileSizeBytes;

// The size is named and not made of bytes: a real file at the limit would take 50 MB of memory in each test.
function aFile(name: string, type: string, size = 100): File {
  const file = new File(['%PDF'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

it.each([
  ['a PDF', aFile('worksheet.pdf', 'application/pdf')],
  ['a PDF the system has given no type', aFile('worksheet.pdf', '')],
  ['a PDF with its ending in capitals and no type', aFile('WORKSHEET.PDF', '')],
  ['a PDF known by its type only', aFile('worksheet', 'application/pdf')],
  ['a PDF exactly at the limit', aFile('book.pdf', 'application/pdf', LIMIT)],
])('finds nothing wrong with %s', (_, file) => {
  expect(fileFault(file, uploadLimits)).toBeNull();
});

it.each([
  ['a document of another kind', aFile('worksheet.docx', 'application/msword')],
  ['a picture whose name only has pdf inside', aFile('pdf.png', 'image/png')],
  ['a file whose name ends with pdf without the dot', aFile('notpdf', '')],
  ['an empty PDF', aFile('empty.pdf', 'application/pdf', 0)],
  ['another kind of file over the limit: its kind is told first', aFile('a.zip', '', LIMIT + 1)],
])('takes %s for a file that is not a PDF or is damaged', (_, file) => {
  expect(fileFault(file, uploadLimits)).toBe('material.unreadable-file');
});

it('finds a PDF one byte over the limit too large', () => {
  const file = aFile('book.pdf', 'application/pdf', LIMIT + 1);

  expect(fileFault(file, uploadLimits)).toBe('material.file-too-large');
});

it('leaves the size to the server while the limits are not known', () => {
  const file = aFile('book.pdf', 'application/pdf', LIMIT + 1);

  expect(fileFault(file, undefined)).toBeNull();
});
