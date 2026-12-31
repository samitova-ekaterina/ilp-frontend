import { useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeAll, expect, it } from 'vitest';
import i18n from 'i18next';
import { refusalOfALeftForm } from '../../../shared/services/formRefusals';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import { LINKS_CHANGED } from '../../../shared/services/otherTabs';
import { ApiError } from '../../../shared/services/request';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { shownMessages } from '../../../shared/testing/messages';
import { anotherTab, aTurnForTheMessages } from '../../../shared/testing/otherTab';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { MATERIALS_PATH, problem, server, uploadLimits } from '../../../shared/testing/server';
import { sentForTheNextUser } from '../../../shared/testing/waitingAction';
import { MATERIALS_KEY, type Upload, useUploadMaterial } from './materialUpload';
import { firstStudyLanguage } from './studyLanguages';
import { UPLOAD_LIMITS_KEY, valuesOfTheLimits } from './uploadLimits';

const upload: Upload = {
  file: new File(['%PDF'], 'Travel.pdf', { type: 'application/pdf' }),
  level: 'A2',
  studyLanguage: 'pl',
  role: 'teacher',
};
const offered = [
  { code: 'en', name: 'English' },
  { code: 'pl', name: 'Polish' },
];

beforeAll(async () => {
  await i18n.loadNamespaces('library');
});

function renderTheUpload(requests = newRequests()) {
  return renderHook(() => useUploadMaterial(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
}

it.each([
  ['a teacher', 'teacher', 'students'],
  ['a learner', 'learner', 'self'],
  ['a user whose role is not known', null, 'self'],
] as const)('sends one form with the file and the choices of %s', async (_, role, audience) => {
  const forms: FormData[] = [];
  server.use(
    http.post(MATERIALS_PATH, async ({ request }) => {
      forms.push(await request.formData());
      return HttpResponse.json({}, { status: 201 });
    }),
  );
  const { result } = renderTheUpload();

  await act(() => result.current.mutateAsync({ ...upload, role }));

  expect(forms).toHaveLength(1);
  const { file, ...words } = Object.fromEntries(forms[0]);
  expect(words).toEqual({
    level: 'A2',
    studyLanguage: 'pl',
    audience,
    rightsConfirmed: 'true',
  });
  expect(file).toMatchObject({ size: 4, type: 'application/pdf' });
});

it('remembers the study language of an upload the server has taken, and of no other', async () => {
  silenceTheErrorLog();
  server.use(http.post(MATERIALS_PATH, () => new HttpResponse(null, { status: 500 })));
  const { result } = renderTheUpload();

  await act(() => result.current.mutateAsync(upload).catch(() => undefined));
  expect(firstStudyLanguage(offered)).toBe('en');

  server.resetHandlers();
  await act(() => result.current.mutateAsync(upload));
  expect(firstStudyLanguage(offered)).toBe('pl');
});

it.each([
  ['a learner', 'learner', true, [LINKS_CHANGED]],
  ['a teacher', 'teacher', false, []],
] as const)(
  'makes the materials outdated after an upload, and the learning links after one of %s',
  async (_, role, links, told) => {
    const tab = anotherTab();
    const requests = newRequests();
    requests.setQueryData([...MATERIALS_KEY, 'own'], []);
    requests.setQueryData(LEARNING_LINKS_KEY, []);
    const { result } = renderTheUpload(requests);

    await act(() => result.current.mutateAsync({ ...upload, role }));
    await aTurnForTheMessages();

    expect(requests.getQueryState([...MATERIALS_KEY, 'own'])?.isInvalidated).toBe(true);
    expect(requests.getQueryState(LEARNING_LINKS_KEY)?.isInvalidated).toBe(links);
    expect(tab.heard).toEqual(told);
    tab.close();
  },
);

it('says that the material is uploaded, and says nothing when it is not', async () => {
  silenceTheErrorLog();
  server.use(http.post(MATERIALS_PATH, () => new HttpResponse(null, { status: 500 })));
  const { result } = renderTheUpload();

  await act(() => result.current.mutateAsync(upload).catch(() => undefined));
  expect(shownMessages()).toEqual([]);

  server.resetHandlers();
  await act(() => result.current.mutateAsync(upload));
  expect(shownMessages()).toEqual(['Material uploaded.']);
});

it.each([
  ['the materials', MATERIALS_KEY],
  ['the learning links', LEARNING_LINKS_KEY],
])(
  'is over with the answer of the server, also when %s on the screen never come',
  async (_, key) => {
    const list = anAnswerHeldBack();
    let readings = 0;
    const { result } = renderHook(
      () => ({
        upload: useUploadMaterial(),
        list: useQuery({
          queryKey: key,
          queryFn: async () => {
            readings += 1;
            if (readings > 1) {
              await list.held();
            }
            return [];
          },
        }),
      }),
      { wrapper: ({ children }) => withRequests(children) },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

    act(() => result.current.upload.mutate({ ...upload, role: 'learner' }));

    await waitFor(() => expect(result.current.upload.isSuccess).toBe(true));
    expect(list.asked()).toBe(1);
    expect(result.current.list.isFetching).toBe(true);
  },
);

it('is not sent for the next user', async () => {
  expect(await sentForTheNextUser(() => useUploadMaterial(), upload, 'post', MATERIALS_PATH)).toBe(
    0,
  );
});

it.each([
  [
    uploadLimits,
    'Upload material: The file has more than 30 pages. Split it and upload the parts.',
  ],
  [undefined, 'Upload material: The file has too many pages. Split it and upload the parts.'],
])('tells a user who has left the form about the limits known: %o', (limits, said) => {
  const requests = newRequests();
  requests.setQueryData(UPLOAD_LIMITS_KEY, limits);
  const { result } = renderTheUpload(requests);
  act(() => result.current.mutate(upload));
  const meta = requests.getMutationCache().getAll()[0].meta!;
  const error = new ApiError(400, problem(400, 'material.too-many-pages'));

  expect(meta.valuesOfTheTexts!(upload, requests)).toEqual(valuesOfTheLimits(limits));
  expect(
    refusalOfALeftForm(error, meta.nameOfTheForm!, meta.valuesOfTheTexts!(upload, requests)),
  ).toBe(said);
});
