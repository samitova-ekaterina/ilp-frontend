import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { answered, askOnce, numberOf } from '../../../shared/services/actions';
import * as otherTabs from '../../../shared/services/otherTabs';
import { useCurrentRole } from '../../../shared/services/currentRole';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { openPageAt } from '../../../shared/testing/pageAt';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  CEFR_LEVELS_PATH,
  cefrLevels,
  LANGUAGES_PATH,
  liza,
  MATERIALS_PATH,
  material,
  ME_PATH,
  nobodySignedIn,
  problem,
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
  openPageAt('/library/upload', MaterialUploadPage, user, '/library');
  return userEvent.setup({ applyAccept: false });
}

afterEach(() => onlineManager.setOnline(true));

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

  const forms = takeTheUploads(() => refusedWith(400, 'material.too-many-pages'));
  await choose(user, 'Choose a file', aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  expect(screen.queryByRole('alert')).toBeNull();
  await user.selectOptions(level(), 'A2');
  await user.click(button('Upload'));
  await user.click(button('Yes, upload'));

  expect(await screen.findByRole('alert')).toHaveTextContent('The file has too many pages.');
  expect(forms).toHaveLength(1);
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

it.each([
  ['levels', CEFR_LEVELS_PATH],
  ['study languages', STUDY_LANGUAGES_PATH],
])(
  'asks again for a list of %s that has come empty: nothing can be chosen from it',
  async (_, path) => {
    server.use(http.get(path, () => HttpResponse.json([])));
    const user = openTheUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This page failed to openIt did not work.',
    );

    server.resetHandlers();
    await user.click(button('Try again'));

    expect(await screen.findByRole('button', { name: 'Choose a file' })).toBeVisible();
  },
);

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

const QUESTION = 'Do you have the rights to this material?';

// From the page just opened to the question about the rights.
async function askAboutTheRights(user: UserEvent, file = aFile('Travel.pdf')) {
  await screen.findByRole('button', { name: 'Choose a file' });
  await choose(user, 'Choose a file', file);
  await user.selectOptions(level(), 'A2');
  await user.click(button('Upload'));
  return screen.findByRole('dialog', { name: QUESTION });
}

// The server with its answer to the upload held back or not; what it has been sent is counted.
function takeTheUploads(answer: () => Response | Promise<Response>) {
  const forms: FormData[] = [];
  server.use(
    http.post(MATERIALS_PATH, async ({ request }) => {
      forms.push(await request.formData());
      return answer();
    }),
  );
  return forms;
}
const taken = () => HttpResponse.json(material, { status: 201 });

it('asks about the rights to the named file before anything is sent', async () => {
  const forms = takeTheUploads(taken);
  const user = openTheUpload();

  const question = await askAboutTheRights(user);

  expect(within(question).getByText('Travel.pdf')).toBeVisible();
  expect(within(question).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  expect(forms).toHaveLength(0);
});

it.each([
  ['Cancel', (user: UserEvent) => user.click(button('Cancel'))],
  [
    'Esc',
    (_: UserEvent, question: HTMLElement) =>
      Promise.resolve(fireEvent(question, new Event('cancel', { cancelable: true }))),
  ],
])('sends nothing after %s and keeps the form for another try', async (_, close) => {
  const forms = takeTheUploads(taken);
  const user = openTheUpload();
  const question = await askAboutTheRights(user);

  await close(user, question);

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Travel.pdf')).toBeVisible();
  expect(level()).toHaveValue('A2');
  expect(button('Upload')).toBeEnabled();
  expect(forms).toHaveLength(0);

  await user.click(button('Upload'));
  expect(await screen.findByRole('dialog', { name: QUESTION })).toBeVisible();
});

it('opens and closes the terms in the window, and starts with them closed each time', async () => {
  const user = openTheUpload();
  const question = await askAboutTheRights(user);
  const terms = within(question).getByRole('button', { name: 'Terms' });
  expect(terms).toHaveAttribute('aria-expanded', 'false');

  await user.click(terms);
  expect(await within(question).findByRole('region', { name: 'Terms and policy' })).toBeVisible();
  expect(terms).toHaveAttribute('aria-expanded', 'true');

  await user.click(terms);
  expect(within(question).queryByRole('region')).toBeNull();

  await user.click(terms);
  await user.click(button('Cancel'));
  await user.click(button('Upload'));
  await screen.findByRole('dialog', { name: QUESTION });
  expect(button('Terms')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: 'Terms and policy' })).toBeNull();
});

it('sends the form once after "Yes, upload", closed until the answer, and opens the library', async () => {
  const answer = anAnswerHeldBack();
  const forms = takeTheUploads(async () => {
    await answer.held();
    return taken();
  });
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.dblClick(button('Yes, upload'));

  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(forms).toHaveLength(1));
  expect(button('Uploading…')).toBeDisabled();
  expect(button('Choose another file')).toBeDisabled();
  expect(level()).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Study language' })).toBeDisabled();
  expect(screen.getByText('Travel.pdf')).toBeVisible();

  answer.letItGo();

  expect(await screen.findByRole('heading', { name: 'The page behind Back' })).toBeVisible();
  expect(forms).toHaveLength(1);
});

it.each([
  ['a teacher', teacher, null, 'students'],
  ['a learner', liza, null, 'self'],
  ['a user of both roles who learns now', teacherAndLearner, 'learner' as const, 'self'],
  ['a user of both roles who teaches now', teacherAndLearner, 'teacher' as const, 'students'],
])('uploads for whom the current role says: %s', async (_, user, role, audience) => {
  useCurrentRole.setState({ role });
  const forms = takeTheUploads(taken);
  const pressing = openTheUpload(user);
  await askAboutTheRights(pressing);

  await pressing.click(button('Yes, upload'));

  await waitFor(() => expect(forms).toHaveLength(1));
  expect(forms[0].get('audience')).toBe(audience);
  expect(forms[0].get('level')).toBe('A2');
});

it('takes the question back when the limits refuse its file, and asks anew about the next one', async () => {
  const limits = anAnswerHeldBack();
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
  );
  const forms = takeTheUploads(taken);
  const user = openTheUpload();
  await askAboutTheRights(user, aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));

  limits.letItGo();

  expect(await screen.findByText(TOO_LARGE)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  await choose(user, 'Choose another file', aFile('Travel.pdf'));
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(button('Upload'));
  expect(
    within(await screen.findByRole('dialog', { name: QUESTION })).getByText('Travel.pdf'),
  ).toBeVisible();
  expect(forms).toHaveLength(0);
});

it('says why the server has refused, keeps the form and forgets the reason at the next try', async () => {
  silenceTheErrorLog();
  const second = anAnswerHeldBack();
  let answers = 0;
  takeTheUploads(async () => {
    answers += 1;
    if (answers === 2) {
      await second.held();
      return taken();
    }
    return HttpResponse.json(problem(400, 'material.too-many-pages'), { status: 400 });
  });
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  const reason = 'The file has more than 30 pages. Split it and upload the parts.';
  expect(await screen.findByText(reason)).toBeVisible();
  expect(level()).toBeEnabled();
  expect(level()).toHaveValue('A2');
  expect(screen.getByText('Travel.pdf')).toBeVisible();

  await choose(user, 'Choose another file', aFile('Travel.pdf'));
  expect(screen.queryByText(reason)).toBeNull();
  await user.click(button('Upload'));
  await user.click(button('Yes, upload'));
  expect(screen.queryByText(reason)).toBeNull();
  second.letItGo();
  expect(await screen.findByRole('heading', { name: 'The page behind Back' })).toBeVisible();
});

it('keeps the button closed while the server asks to wait', async () => {
  silenceTheErrorLog();
  takeTheUploads(() =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': '60' },
    }),
  );
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  expect(await screen.findByText(/^Too many attempts\. Try again in/)).toBeVisible();
  expect(button('Upload')).toBeDisabled();
});

it('waits without the network with the form closed, and goes by itself when it is back', async () => {
  const forms = takeTheUploads(taken);
  const user = openTheUpload();
  await askAboutTheRights(user);
  act(() => onlineManager.setOnline(false));

  await user.click(button('Yes, upload'));

  expect(button('Uploading…')).toBeDisabled();
  expect(level()).toBeDisabled();
  expect(forms).toHaveLength(0);

  act(() => onlineManager.setOnline(true));

  expect(await screen.findByRole('heading', { name: 'The page behind Back' })).toBeVisible();
  expect(forms).toHaveLength(1);
});

it('goes once also when both presses come before the next drawing', async () => {
  const forms = takeTheUploads(taken);
  const user = openTheUpload();
  await askAboutTheRights(user);
  const yes = button('Yes, upload');

  act(() => {
    yes.click();
    yes.click();
  });

  expect(await screen.findByRole('heading', { name: 'The page behind Back' })).toBeVisible();
  expect(forms).toHaveLength(1);
});

it('takes the reason of the server away with its file, and says only what is wrong with the next one', async () => {
  silenceTheErrorLog();
  takeTheUploads(() => HttpResponse.json(problem(400, 'material.too-many-pages'), { status: 400 }));
  const user = openTheUpload();
  await askAboutTheRights(user);
  await user.click(button('Yes, upload'));
  expect(await screen.findByText(/more than 30 pages/)).toBeVisible();

  await choose(user, 'Choose another file', aFile('notes.docx'));

  expect(screen.queryByText(/more than 30 pages/)).toBeNull();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByText(NOT_A_PDF)).toBeVisible();
});

it('keeps counting a pause of the server when another file is chosen', async () => {
  silenceTheErrorLog();
  takeTheUploads(() =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': '60' },
    }),
  );
  const user = openTheUpload();
  await askAboutTheRights(user);
  await user.click(button('Yes, upload'));
  await screen.findByText(/^Too many attempts/);

  await choose(user, 'Choose another file', aFile('Other.pdf'));

  expect(screen.getByText(/^Too many attempts/)).toBeVisible();
  expect(button('Upload')).toBeDisabled();
});

it('shows a refusal of a field at that field and puts the focus there', async () => {
  silenceTheErrorLog();
  takeTheUploads(() =>
    HttpResponse.json(
      { ...problem(400, 'common.bad-request'), errors: [{ field: 'level', code: 'unknown' }] },
      { status: 400 },
    ),
  );
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  await waitFor(() => expect(level()).toBeInvalid());
  expect(level()).toHaveAccessibleDescription('Check this field');
  expect(level()).toHaveFocus();
  expect(screen.queryByText('It did not work.')).toBeNull();
});

it('leaves a file on its way to the server when the limits come only then', async () => {
  const limits = anAnswerHeldBack();
  const answer = anAnswerHeldBack();
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json({ ...uploadLimits, maxPageCount: 7 });
    }),
  );
  silenceTheErrorLog();
  const forms = takeTheUploads(async () => {
    await answer.held();
    return new HttpResponse(null, { status: 500 });
  });
  const user = openTheUpload();
  await askAboutTheRights(user, aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  await user.click(button('Yes, upload'));
  await waitFor(() => expect(forms).toHaveLength(1));

  limits.letItGo();

  // The hint shows that the limits have come.
  expect(await screen.findByText(/up to 7 pages and 50 MB/)).toBeInTheDocument();
  expect(button('Uploading…')).toBeDisabled();
  expect(screen.queryByText(TOO_LARGE)).toBeNull();

  answer.letItGo();

  expect(await screen.findByText(TOO_LARGE)).toBeVisible();
  expect(button('Choose another file')).toBeEnabled();
});

it('gives the focus to the button of the file when the limits come before its refusal', async () => {
  silenceTheErrorLog();
  const limits = anAnswerHeldBack();
  const answer = anAnswerHeldBack();
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
  );
  const forms = takeTheUploads(async () => {
    await answer.held();
    return refusedWith(413, 'material.file-too-large');
  });
  const user = openTheUpload();
  await askAboutTheRights(user, aFile('book.pdf', uploadLimits.maxFileSizeBytes + 1));
  await user.click(button('Yes, upload'));
  await waitFor(() => expect(forms).toHaveLength(1));
  limits.letItGo();
  await screen.findByText(/up to 30 pages and 50 MB/);

  answer.letItGo();

  expect(await screen.findByRole('alert')).toHaveTextContent(TOO_LARGE);
  expect(button('Choose another file')).toHaveFocus();
});

const refusedWith = (status: number, code: string, errors?: { field: string; code: string }[]) =>
  HttpResponse.json({ ...problem(status, code), errors }, { status });

it.each([
  ['one byte under the limit', -1, 'The file is too large.'],
  ['exactly at it', 0, 'The file is too large.'],
  ['one byte over it', 1, 'The file is larger than 50 MB.'],
])(
  'names the limit that comes after a refused size only where it is the reason: %s',
  async (_, over, reason) => {
    silenceTheErrorLog();
    const limits = anAnswerHeldBack();
    server.use(
      http.get(UPLOAD_LIMITS_PATH, async () => {
        await limits.held();
        return HttpResponse.json(uploadLimits);
      }),
    );
    takeTheUploads(() => refusedWith(413, 'material.file-too-large'));
    const user = openTheUpload();
    await askAboutTheRights(user, aFile('book.pdf', uploadLimits.maxFileSizeBytes + over));
    await user.click(button('Yes, upload'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^The file is too large\./);

    limits.letItGo();
    await screen.findByText(/up to 30 pages and 50 MB/);

    expect(screen.getByRole('alert')).toHaveTextContent(reason);
  },
);

it.each([
  [
    'a file within the limit known here',
    () => refusedWith(413, 'material.file-too-large'),
    'The file is too large. Split it and upload the parts.',
  ],
  [
    'a file too large for a server on the way, which says no more',
    () => new HttpResponse('<html></html>', { status: 413, headers: { 'Retry-After': '60' } }),
    'The file is too large. Split it and upload the parts.',
  ],
  ['a file that cannot be opened', () => refusedWith(415, 'material.unreadable-file'), NOT_A_PDF],
  [
    'a file with too many pages',
    () => refusedWith(400, 'material.too-many-pages'),
    'The file has more than 30 pages. Split it and upload the parts.',
  ],
  [
    'a file with a password',
    () => refusedWith(400, 'material.password-protected'),
    'The file is protected by a password. Remove the protection and upload it again.',
  ],
  [
    'a file that forbids copying',
    () => refusedWith(400, 'material.extraction-not-allowed'),
    'The file forbids copying text. Upload a file without this restriction.',
  ],
  [
    'a scan',
    () => refusedWith(400, 'material.no-text-layer'),
    'The file has no text: it is a scan or photos. Upload a PDF with selectable text.',
  ],
  [
    'an empty file',
    () => refusedWith(400, 'common.bad-request', [{ field: 'file', code: 'empty' }]),
    NOT_A_PDF,
  ],
  [
    'a file that has not come',
    () => refusedWith(400, 'common.bad-request', [{ field: 'file', code: 'missing' }]),
    'Choose a PDF file',
  ],
  [
    'a file with no name',
    () => refusedWith(400, 'common.bad-request', [{ field: 'file', code: 'not-blank' }]),
    'Check this field',
  ],
])('says under the name of the file that the server refuses %s', async (_, answer, reason) => {
  silenceTheErrorLog();
  takeTheUploads(answer);
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(screen.getAllByText(reason)).toHaveLength(1);
  const another = button('Choose another file');
  expect(another).toHaveAccessibleDescription(`Travel.pdf ${reason}`);
  expect(another).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
  expect(level()).toHaveValue('A2');
  expect(level()).toBeEnabled();

  await choose(user, 'Choose another file', aFile('Other.pdf'));

  expect(screen.queryByText(reason)).toBeNull();
  expect(button('Upload')).toBeEnabled();
});

const CHANGED = 'The file was changed or deleted. Choose it again.';

// The browser gives no more of a file changed on the disk after it was chosen.
function changeOnTheDisk(file: File) {
  file.slice = () =>
    Object.assign(new Blob(), {
      arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')),
    });
}

it('says that the file was changed after it was chosen, and sends nothing', async () => {
  silenceTheErrorLog();
  const forms = takeTheUploads(taken);
  const file = aFile('Travel.pdf');
  const user = openTheUpload();
  await askAboutTheRights(user, file);
  changeOnTheDisk(file);

  await user.click(button('Yes, upload'));

  expect(await screen.findByRole('alert')).toHaveTextContent(CHANGED);
  expect(button('Choose another file')).toHaveFocus();
  expect(level()).toHaveValue('A2');
  expect(forms).toHaveLength(0);
});

it.each([
  ['the first token, when the limits that come meanwhile are less', 'first', TOO_LARGE],
  ['the first token, when it is changed meanwhile', 'first', CHANGED],
  ['a new token, when the limits that come meanwhile are less', 'new', TOO_LARGE],
  ['a new token, when it is changed meanwhile', 'new', CHANGED],
])('does not send the file after the wait for %s', async (_, awaited, reason) => {
  silenceTheErrorLog();
  const limits = anAnswerHeldBack();
  const token = anAnswerHeldBack();
  if (awaited === 'new') {
    document.cookie = 'XSRF-TOKEN=out-of-date; Path=/';
  }
  server.use(
    http.get(UPLOAD_LIMITS_PATH, async () => {
      await limits.held();
      return HttpResponse.json(uploadLimits);
    }),
    http.get(LANGUAGES_PATH, async () => {
      await token.held();
      document.cookie = 'XSRF-TOKEN=in-time; Path=/';
      return HttpResponse.json([]);
    }),
  );
  const forms = takeTheUploads(() =>
    forms.length === 1 && awaited === 'new' ? refusedWith(403, 'auth.csrf') : taken(),
  );
  const file = aFile(
    'book.pdf',
    reason === TOO_LARGE ? uploadLimits.maxFileSizeBytes + 1 : undefined,
  );
  const user = openTheUpload();
  await askAboutTheRights(user, file);
  await user.click(button('Yes, upload'));
  await waitFor(() => expect(token.asked()).toBe(1));
  const sentBefore = awaited === 'new' ? 1 : 0;
  expect(forms).toHaveLength(sentBefore);

  if (reason === TOO_LARGE) {
    limits.letItGo();
    await screen.findByText(/up to 30 pages and 50 MB/);
  } else {
    changeOnTheDisk(file);
  }
  token.letItGo();

  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(button('Choose another file')).toHaveFocus();
  expect(level()).toBeEnabled();
  expect(forms).toHaveLength(sentBefore);
});

it.each([
  ['the first try, when the limits that come meanwhile are less', 0, TOO_LARGE],
  ['the first try, when it is changed meanwhile', 0, CHANGED],
  ['the second try, when the limits that come meanwhile are less', 1, TOO_LARGE],
  ['the second try, when it is changed meanwhile', 1, CHANGED],
])(
  'does not send the file after it is asked who is signed in before %s',
  async (_, sentBefore, reason) => {
    silenceTheErrorLog();
    // This tab hears of no other one, so it asks who is signed in before each try.
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    document.cookie = 'XSRF-TOKEN=out-of-date; Path=/';
    const limits = anAnswerHeldBack();
    const whoAmI = anAnswerHeldBack();
    const forms = takeTheUploads(() => refusedWith(403, 'auth.csrf'));
    let asked = 0;
    server.use(
      http.get(UPLOAD_LIMITS_PATH, async () => {
        await limits.held();
        return HttpResponse.json(uploadLimits);
      }),
      http.get(LANGUAGES_PATH, () => {
        document.cookie = 'XSRF-TOKEN=in-time; Path=/';
        return HttpResponse.json([]);
      }),
    );
    const file = aFile(
      'book.pdf',
      reason === TOO_LARGE ? uploadLimits.maxFileSizeBytes + 1 : undefined,
    );
    const user = openTheUpload();
    await askAboutTheRights(user, file);
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked > sentBefore) {
          await whoAmI.held();
        }
        return HttpResponse.json(teacher);
      }),
    );
    await user.click(button('Yes, upload'));
    await waitFor(() => expect(whoAmI.asked()).toBe(1));
    expect(forms).toHaveLength(sentBefore);

    if (reason === TOO_LARGE) {
      limits.letItGo();
      await screen.findByText(/up to 30 pages and 50 MB/);
    } else {
      changeOnTheDisk(file);
    }
    whoAmI.letItGo();

    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
    expect(level()).toBeEnabled();
    expect(forms).toHaveLength(sentBefore);
  },
);

it.each([
  ['the reason of the file', () => problem(400, 'material.no-text-layer'), /^The file has no text/],
  [
    'an error of the field of the file',
    () => ({
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'file', code: 'missing' }],
    }),
    'Choose a PDF file',
  ],
])('keeps %s with that file also when the server asks to wait', async (_, body, reason) => {
  silenceTheErrorLog();
  takeTheUploads(() =>
    HttpResponse.json(body(), { status: 400, headers: { 'Retry-After': '60' } }),
  );
  const user = openTheUpload();
  await askAboutTheRights(user);
  await user.click(button('Yes, upload'));
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);

  await choose(user, 'Choose another file', aFile('Other.pdf'));

  expect(screen.queryByText(reason)).toBeNull();
  expect(button('Upload')).toBeEnabled();
});

it('stays closed while an upload from this form opened earlier is on its way', async () => {
  askOnce('material-upload');
  openTheUpload();

  expect(await screen.findByRole('button', { name: 'Choose a file' })).toBeDisabled();
  expect(level()).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Study language' })).toBeDisabled();
  expect(button('Uploading…')).toBeDisabled();

  act(() => answered('material-upload', numberOf('material-upload')));

  expect(button('Choose a file')).toBeEnabled();
  expect(level()).toBeEnabled();
  expect(button('Upload')).toBeEnabled();
});

it('says at the end of the form that it did not work when the server names no reason', async () => {
  silenceTheErrorLog();
  takeTheUploads(() => refusedWith(400, 'common.bad-request'));
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  expect(await screen.findByRole('alert')).toHaveTextContent('It did not work.');
  expect(screen.queryByText(/hidden character/)).toBeNull();
  expect(button('Upload')).toBeEnabled();
});

it('says at the end of the form what to do when the kind of the sent data is not taken', async () => {
  silenceTheErrorLog();
  takeTheUploads(() => refusedWith(415, 'common.unsupported-media-type'));
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    /^It did not work\. Refresh the page and upload the file again\.$/,
  );
  expect(button('Upload')).toBeEnabled();
});

it('takes a refusal with no reason away with the choice of another file', async () => {
  silenceTheErrorLog();
  takeTheUploads(() => refusedWith(400, 'common.bad-request'));
  const user = openTheUpload();
  await askAboutTheRights(user);
  await user.click(button('Yes, upload'));
  await screen.findByText('It did not work.');

  await choose(user, 'Choose another file', aFile('Other.pdf'));

  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the form as it is when the server refuses the role: a message at the top tells it', async () => {
  silenceTheErrorLog();
  takeTheUploads(() => refusedWith(403, 'auth.forbidden'));
  const user = openTheUpload();
  await askAboutTheRights(user);

  await user.click(button('Yes, upload'));

  await waitFor(() => expect(button('Upload')).toBeEnabled());
  expect(screen.getByText('Travel.pdf')).toBeVisible();
  expect(level()).toHaveValue('A2');
  expect(screen.queryByRole('alert')).toBeNull();
});
