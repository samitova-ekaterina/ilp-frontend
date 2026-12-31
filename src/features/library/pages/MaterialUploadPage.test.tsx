import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { useCurrentRole } from '../../../shared/services/currentRole';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { openPageAt } from '../../../shared/testing/pageAt';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  CEFR_LEVELS_PATH,
  cefrLevels,
  liza,
  nobodySignedIn,
  server,
  signedInAs,
  STUDY_LANGUAGES_PATH,
  studyLanguages,
  teacher,
  teacherAndLearner,
  UPLOAD_LIMITS_PATH,
  uploadLimits,
} from '../../../shared/testing/server';
import MaterialUploadPage from './MaterialUploadPage';

const TOO_LARGE = 'The file is larger than 50 MB. Split it and upload the parts.';
const NOT_A_PDF = 'The file is not a PDF or is damaged. Upload another PDF file.';

function openTheUpload(user: MeResponse = teacher) {
  openPageAt('/library/upload', MaterialUploadPage, user, '/lessons');
  return userEvent.setup({ applyAccept: false });
}

const button = (name: string) => screen.getByRole('button', { name });
const level = () => screen.getByRole('combobox', { name: 'Material level' });

// As large as it says: a request does not go with a size that is not of its file.
function aFile(name: string, size?: number): File {
  const type = name.endsWith('.pdf') ? 'application/pdf' : '';
  return new File([size === undefined ? '%PDF' : new Uint8Array(size)], name, { type });
}

// jsdom opens no window of the system: the test sees that the button asks for one and gives the file itself.
async function choose(user: UserEvent, pressed: string, file: File) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const asked = vi.spyOn(input, 'click').mockImplementation(() => {});
  await user.click(button(pressed));
  expect(asked).toHaveBeenCalledTimes(1);
  asked.mockRestore();
  fireEvent.change(input, { target: { files: [file] } });
}

it('opens with no file, no level and the first language', async () => {
  openTheUpload();

  expect(await screen.findByRole('button', { name: 'Choose a file' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  expect(level()).toHaveDisplayValue('Not chosen');
  expect(
    within(level())
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Not chosen', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
  expect(screen.getByRole('combobox', { name: 'Study language' })).toHaveDisplayValue('English');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('opens in Russian with the language named in Russian', async () => {
  await i18n.changeLanguage('ru');
  openTheUpload();

  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Загрузить материал');
  expect(await screen.findByRole('combobox', { name: 'Изучаемый язык' })).toHaveDisplayValue(
    'Английский',
  );
});

it('opens with the language of the last upload from the device', async () => {
  localStorage.setItem('ilp.study-language', 'pl');
  server.use(
    http.get(STUDY_LANGUAGES_PATH, () =>
      HttpResponse.json([
        { code: 'en', name: 'English' },
        { code: 'pl', name: 'Polish' },
      ]),
    ),
  );
  openTheUpload();

  expect(await screen.findByRole('combobox', { name: 'Study language' })).toHaveValue('pl');
});

it.each([
  ['a teacher', teacher, null, '/lessons'],
  ['a learner', liza, null, '/today'],
  ['a user of both roles who learns now', teacherAndLearner, 'learner' as const, '/today'],
])('leads %s back to the home page of the current role', async (_, user, role, home) => {
  useCurrentRole.setState({ role });
  openTheUpload(user);

  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', home),
  );
});

it('leads back to the first page while it is not known who the user is', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  render(<MemoryRouter>{withRequests(<MaterialUploadPage />)}</MemoryRouter>);

  expect(await screen.findByRole('link', { name: 'Back' })).toHaveAttribute('href', '/');
});

it('names the chosen file and lets the user choose another one', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  await choose(user, 'Choose a file', aFile('Clothes worksheet.pdf'));

  expect(screen.getByText('Clothes worksheet.pdf')).toBeVisible();
  expect(button('Choose another file')).toHaveFocus();
  expect(button('Choose another file')).toHaveAccessibleDescription('Clothes worksheet.pdf');
  expect(screen.queryByRole('button', { name: 'Choose a file' })).toBeNull();

  await choose(user, 'Choose another file', aFile('Travel.pdf'));

  expect(screen.getByText('Travel.pdf')).toBeVisible();
  expect(screen.queryByText('Clothes worksheet.pdf')).toBeNull();
});

it('keeps the chosen file when the window of the system is closed without another one', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('Travel.pdf'));

  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await user.upload(input, []);

  expect(screen.getByText('Travel.pdf')).toBeVisible();
});

it('empties the field after each choice, so the same file can be chosen again', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;

  await user.upload(input, aFile('Travel.pdf'));

  expect(screen.getByText('Travel.pdf')).toBeVisible();
  expect(input.files).toHaveLength(0);
});

it('offers only PDF files in the window of the system', async () => {
  openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  expect(document.querySelector('input[type="file"]')).toHaveAttribute(
    'accept',
    'application/pdf,.pdf',
  );
});

it.each([
  ['a file that is not a PDF', aFile('notes.docx'), NOT_A_PDF],
  ['a file over the limit', aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1), TOO_LARGE],
])('refuses %s at once and offers to choose another one', async (_, file, reason) => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await user.selectOptions(level(), 'A2');

  await choose(user, 'Choose a file', file);

  expect(await screen.findByText(reason)).toBeVisible();
  expect(screen.getByText(file.name)).toBeVisible();
  // One button only, the main one: the focus is on it, and a screen reader says why.
  expect(button('Choose another file')).toHaveFocus();
  expect(button('Choose another file')).toHaveAccessibleDescription(`${file.name} ${reason}`);
  expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();

  await choose(user, 'Choose another file', aFile('Travel.pdf'));

  expect(screen.queryByText(reason)).toBeNull();
  expect(button('Upload')).toBeVisible();
  expect(button('Choose another file')).toHaveFocus();
  expect(level()).toHaveValue('A2');
});

it('refuses a large file once the limits come, also after it was chosen', async () => {
  const limits = anAnswerHeldBack();
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
  );
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  expect(button('Upload')).toBeVisible();

  limits.letItGo();

  expect(await screen.findByText(TOO_LARGE)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
  // The button that had the focus has gone with the refusal: the focus is on the one that took its place.
  expect(button('Choose another file')).toHaveFocus();
});

it('leaves the focus where the user is when the limits refuse the file later', async () => {
  const limits = anAnswerHeldBack();
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
  );
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  await user.click(level());

  limits.letItGo();

  expect(await screen.findByText(TOO_LARGE)).toBeVisible();
  expect(level()).toHaveFocus();
});

it('asks for the limits together with the lists and does not wait for them', async () => {
  const levels = anAnswerHeldBack();
  const limits = anAnswerHeldBack();
  server.use(
    http.get(CEFR_LEVELS_PATH, async () => {
      await levels.held();
      return HttpResponse.json(cefrLevels);
    }),
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
  );
  const user = openTheUpload();
  await waitFor(() => expect(levels.asked()).toBe(1));
  await waitFor(() => expect(limits.asked()).toBe(1));

  levels.letItGo();

  await user.click(await screen.findByRole('button', { name: 'About the file' }));
  expect(screen.getByText('PDF with selectable text')).toBeVisible();
  limits.letItGo();
  expect(
    await screen.findByText('PDF with selectable text, up to 30 pages and 50 MB'),
  ).toBeVisible();
});

it('says a refusal of the next file anew, also when it is the same', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await user.click(button('Upload'));
  const missing = await screen.findByRole('alert');
  await choose(user, 'Choose a file', aFile('notes.docx'));
  const first = screen.getByRole('alert');
  expect(first).not.toBe(missing);

  await choose(user, 'Choose another file', aFile('other.docx'));

  // A screen reader says a line when it appears, not when it stays.
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_A_PDF);
  expect(screen.getByRole('alert')).not.toBe(first);
});

it('names the limits of the server in the hint', async () => {
  server.use(
    http.get(UPLOAD_LIMITS_PATH, () =>
      HttpResponse.json({ maxFileSizeBytes: 10 * 1024 * 1024, maxPageCount: 1 }),
    ),
  );
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  await user.click(button('About the file'));

  expect(await screen.findByText('PDF with selectable text, up to 1 page and 10 MB')).toBeVisible();
});

it('works without the limits: the hint names no numbers, and a large file is left to the server', async () => {
  silenceTheErrorLog();
  server.use(http.get(UPLOAD_LIMITS_PATH, () => new HttpResponse(null, { status: 500 })));
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  await user.click(button('About the file'));
  expect(screen.getByText('PDF with selectable text')).toBeVisible();

  await choose(user, 'Choose a file', aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  expect(button('Upload')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says what is missing at its place and puts the focus on the first of them', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });

  await user.click(button('Upload'));

  expect(await screen.findByText('Choose a PDF file')).toBeVisible();
  expect(screen.getByText('Choose the material level')).toBeVisible();
  await waitFor(() => expect(button('Choose a file')).toHaveFocus());
  expect(button('Choose a file')).toHaveAccessibleDescription('Choose a PDF file');
  expect(level()).toBeInvalid();

  await choose(user, 'Choose a file', aFile('Travel.pdf'));
  await user.selectOptions(level(), 'B1');

  await waitFor(() => expect(screen.queryByText('Choose the material level')).toBeNull());
  expect(screen.queryByText('Choose a PDF file')).toBeNull();
});

it('does not say again that a file is missing when a good one has been chosen', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await user.click(button('Upload'));
  await screen.findByRole('alert');
  // A screen reader says each alert that appears, also one that is gone at the next moment.
  const said: string[] = [];
  const observer = new MutationObserver((changes) =>
    changes.forEach(({ addedNodes }) =>
      addedNodes.forEach((node) => {
        if (node instanceof Element && node.matches('[role="alert"]')) {
          said.push(node.textContent);
        }
      }),
    ),
  );
  observer.observe(document.body, { childList: true, subtree: true });

  await choose(user, 'Choose a file', aFile('Travel.pdf'));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  observer.disconnect();

  expect(said).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('puts the focus on the level when only the level is missing', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('Travel.pdf'));

  await user.click(button('Upload'));

  await waitFor(() => expect(level()).toHaveFocus());
  expect(screen.getByText('Choose the material level')).toBeVisible();
});

it('waits for the lists under its heading, with the way back', async () => {
  const levels = anAnswerHeldBack();
  server.use(
    http.get(CEFR_LEVELS_PATH, async () => {
      await levels.held();
      return HttpResponse.json(cefrLevels);
    }),
  );
  openTheUpload();

  expect(await screen.findByRole('status')).toHaveTextContent('Loading…');
  expect(screen.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();

  levels.letItGo();
  expect(await screen.findByRole('button', { name: 'Upload' })).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
});

it.each([
  ['the levels', CEFR_LEVELS_PATH],
  ['the study languages', STUDY_LANGUAGES_PATH],
])('says that %s have not come and asks for them again', async (_, path) => {
  silenceTheErrorLog();
  server.use(http.get(path, () => new HttpResponse(null, { status: 500 })));
  const user = openTheUpload();

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This page failed to openIt did not work. Try again in a minute.',
  );
  expect(screen.getByRole('link', { name: 'Back' })).toBeVisible();

  server.resetHandlers();
  await user.click(button('Try again'));

  expect(await screen.findByRole('button', { name: 'Choose a file' })).toBeVisible();
  // The pressed button has gone: the keyboard goes on from the heading, not from the top of the page.
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it('asks again for each list that has not come, and says so when the new attempt fails too', async () => {
  silenceTheErrorLog();
  const asked = { levels: 0, languages: 0 };
  server.use(
    http.get(CEFR_LEVELS_PATH, () => {
      asked.levels += 1;
      return new HttpResponse(null, { status: 500 });
    }),
    http.get(STUDY_LANGUAGES_PATH, () => {
      asked.languages += 1;
      return new HttpResponse(null, { status: 500 });
    }),
  );
  const user = openTheUpload();
  await screen.findByRole('alert');
  await waitFor(() => expect(asked).toEqual({ levels: 1, languages: 1 }));

  await user.click(button('Try again'));
  await waitFor(() => expect(asked).toEqual({ levels: 2, languages: 2 }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This page failed to open');

  server.resetHandlers();
  await user.click(button('Try again'));
  expect(await screen.findByRole('button', { name: 'Choose a file' })).toBeVisible();
});

it('says at once that one list has not come, while the other one is still on its way', async () => {
  silenceTheErrorLog();
  const languages = anAnswerHeldBack();
  server.use(
    http.get(CEFR_LEVELS_PATH, () => new HttpResponse(null, { status: 500 })),
    http.get(STUDY_LANGUAGES_PATH, async () => {
      await languages.held();
      return HttpResponse.json(studyLanguages);
    }),
  );
  openTheUpload();

  expect(await screen.findByRole('alert')).toHaveTextContent('This page failed to open');

  await act(async () => languages.letItGo());
  expect(screen.getByRole('alert')).toBeVisible();
});

it('keeps the form with its file when a list is read again and does not come', async () => {
  silenceTheErrorLog();
  const requests = newRequests();
  server.use(signedInAs(teacher));
  render(<MemoryRouter>{withRequests(<MaterialUploadPage />, requests)}</MemoryRouter>);
  const user = userEvent.setup();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('Travel.pdf'));
  server.use(http.get(CEFR_LEVELS_PATH, () => new HttpResponse(null, { status: 500 })));

  await act(() => requests.refetchQueries({ queryKey: ['cefr-levels'] }));

  expect(requests.getQueryState(['cefr-levels'])).toMatchObject({ status: 'error' });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByText('Travel.pdf')).toBeVisible();
});

it('keeps the file and the level when the language of the screen changes', async () => {
  const user = openTheUpload();
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', aFile('notes.docx'));
  await user.selectOptions(level(), 'A2');

  await act(() => i18n.changeLanguage('ru'));

  expect(screen.getByText('Файл не PDF или повреждён. Загрузите другой файл PDF.')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Уровень материала' })).toHaveValue('A2');
});
