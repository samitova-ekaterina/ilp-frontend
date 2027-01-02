import { useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeAll, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import { ActionTakenBack, takeBack } from '../../../shared/services/actions';
import { refusalOfALeftForm } from '../../../shared/services/formRefusals';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import { useNotSentAfterLeaving } from '../../../shared/services/owner';
import { ME_KEY } from '../../../shared/services/me';
import * as otherTabs from '../../../shared/services/otherTabs';
import { RefusedHere } from '../../../shared/services/refusals';
import { ApiError, NETWORK_FAILURE } from '../../../shared/services/request';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { shownMessages } from '../../../shared/testing/messages';
import { anotherTab, aTurnForTheMessages } from '../../../shared/testing/otherTab';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  LANGUAGES_PATH,
  material,
  MATERIALS_PATH,
  ME_PATH,
  problem,
  server,
  teacher,
  uploadLimits,
} from '../../../shared/testing/server';
import { sentForTheNextUser } from '../../../shared/testing/waitingAction';
import { MATERIALS_KEY, theLastChange } from './materialReadings';
import { type Upload, useUploadMaterial } from './materialUpload';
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
      return HttpResponse.json(material, { status: 201 });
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
  ['a learner', 'learner', true, [otherTabs.LINKS_CHANGED]],
  ['a teacher', 'teacher', false, []],
] as const)(
  'makes the materials outdated after an upload, and the learning links after one of %s',
  async (_, role, links, told) => {
    const tab = anotherTab();
    const requests = newRequests();
    // Named in full: a list of another section is found by the same words, and not by the constant.
    requests.setQueryData(['materials', 'own'], []);
    requests.setQueryData(LEARNING_LINKS_KEY, []);
    const { result } = renderTheUpload(requests);

    await act(() => result.current.mutateAsync({ ...upload, role }));
    await aTurnForTheMessages();

    expect(requests.getQueryState(['materials', 'own'])?.isInvalidated).toBe(true);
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
  ['201 with an object that is no material', () => HttpResponse.json({}, { status: 201 })],
  ['200 with the material', () => HttpResponse.json(material)],
  ['202 with the material', () => HttpResponse.json(material, { status: 202 })],
  ['201 with a blank number', () => HttpResponse.json({ ...material, id: ' ' }, { status: 201 })],
  ['201 with a number of a kind', () => HttpResponse.json({ ...material, id: 5 }, { status: 201 })],
  ['201 with nothing', () => new HttpResponse(null, { status: 201 })],
  ['204', () => new HttpResponse(null, { status: 204 })],
  ['201 that breaks off', () => new HttpResponse('{"id":"mat', { status: 201 })],
  ['no answer at all', () => HttpResponse.error()],
  ['500 of a server on the way', () => new HttpResponse('<html></html>', { status: 500 })],
  ['502 of a server on the way', () => new HttpResponse('<html></html>', { status: 502 })],
  ['504 of a server on the way', () => new HttpResponse('<html></html>', { status: 504 })],
  ['524 of a server on the way', () => new HttpResponse('<html></html>', { status: 524 })],
])(
  'says that the upload is not confirmed without the material in the answer: %s',
  async (_, answer) => {
    silenceTheErrorLog();
    let asked = 0;
    server.use(
      http.post(MATERIALS_PATH, () => {
        asked += 1;
        return answer();
      }),
    );
    const requests = newRequests();
    requests.setQueryData(['materials', 'own'], []);
    requests.setQueryData(LEARNING_LINKS_KEY, []);
    const { result } = renderTheUpload(requests);

    const failure = await act(() =>
      result.current.mutateAsync({ ...upload, role: 'learner' }).catch((error) => error),
    );

    // The material may be saved: the lists are read anew.
    expect(requests.getQueryState(['materials', 'own'])?.isInvalidated).toBe(true);
    expect(requests.getQueryState(LEARNING_LINKS_KEY)?.isInvalidated).toBe(true);
    expect(failure).toMatchObject({ problem: { code: 'upload.outcome-unknown' } });
    expect(refusalOfALeftForm(failure as ApiError, 'library:upload.title')).toBe(
      'Upload material: The upload of the file could not be confirmed.',
    );
    expect(shownMessages()).toEqual([]);
    expect(firstStudyLanguage(offered)).toBe('en');
    expect(asked).toBe(1);
  },
);

it('reads the list after an upload without waiting for the numbers that do not come', async () => {
  const numbers = anAnswerHeldBack();
  let lists = 0;
  const readingOf = (key: string, read: () => Promise<void>) => ({
    queryKey: [...MATERIALS_KEY, key],
    queryFn: async () => {
      const asOf = theLastChange();
      await read();
      return { asOf };
    },
  });
  const { result } = renderHook(
    () => ({
      upload: useUploadMaterial(),
      list: useQuery(readingOf('list', () => Promise.resolve(void (lists += 1)))),
      numbers: useQuery(readingOf('numbers', numbers.held)),
    }),
    { wrapper: ({ children }) => withRequests(children) },
  );
  await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

  act(() => result.current.upload.mutate(upload));

  await waitFor(() => expect(lists).toBe(2));
  expect(result.current.numbers.isPending).toBe(true);
  numbers.letItGo();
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
            return { asOf: theLastChange() };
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

  // The form that is still open tells it, and the common handler keeps silent.
  expect(meta.refusalShownByForm).toBe(true);
  expect(meta.valuesOfTheTexts!(upload, requests)).toEqual(valuesOfTheLimits(limits));
  expect(
    refusalOfALeftForm(error, meta.nameOfTheForm!, meta.valuesOfTheTexts!(upload, requests)),
  ).toBe(said);
});

it.each([
  [403, 'auth.forbidden', 'upload.role-refused'],
  [403, 'auth.csrf', 'auth.csrf'],
  [400, 'common.bad-request', 'upload.refused'],
  [413, 'material.file-too-large', 'material.size-refused'],
  [415, 'material.unreadable-file', 'material.unreadable-file'],
  [415, 'common.unsupported-media-type', 'upload.type-refused'],
  [409, 'common.conflict', 'common.conflict'],
  // This page has no words for it, and every object of the language has a property of this name.
  [400, 'constructor', 'constructor'],
])('gives the refusal %i %s the name %s', async (status, code, name) => {
  silenceTheErrorLog();
  server.use(http.post(MATERIALS_PATH, () => HttpResponse.json(problem(status, code), { status })));
  const { result } = renderTheUpload();

  const refused = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(refused).toMatchObject({ status, problem: { code: name, requestId: 'prepared-request' } });
});

it('names a file that can no longer be read as found here, and asks the server nothing', async () => {
  silenceTheErrorLog();
  const cause = new DOMException('', 'NotReadableError');
  const file = new File(['%PDF'], 'Travel.pdf', { type: 'application/pdf' });
  file.slice = () => Object.assign(new Blob(), { arrayBuffer: () => Promise.reject(cause) });
  let asked = 0;
  server.use(
    http.post(MATERIALS_PATH, () => {
      asked += 1;
      return HttpResponse.json(material, { status: 201 });
    }),
  );
  const { result } = renderTheUpload();

  const refused = await act(() =>
    result.current.mutateAsync({ ...upload, file }).catch((error: unknown) => error),
  );

  expect(refused).toBeInstanceOf(RefusedHere);
  expect(refused).toMatchObject({ code: 'material.file-changed', cause });
  expect(refused).not.toBeInstanceOf(ApiError);
  expect(asked).toBe(0);
});

const NO_NUMBER = 'Upload material: The file is too large. Split it and upload the parts.';

it.each([
  ['one byte over the limit known by then', -1, /: The file is larger than \d/],
  ['exactly at it', 0, NO_NUMBER],
  ['one byte under it', 1, NO_NUMBER],
  ['with no limit known', undefined, NO_NUMBER],
])('names the limit to a user who has left, for a file %s', async (_, above, said) => {
  silenceTheErrorLog();
  const requests = newRequests();
  for (const body of [problem(413, 'material.file-too-large'), null]) {
    requests.removeQueries({ queryKey: UPLOAD_LIMITS_KEY });
    server.use(
      http.post(MATERIALS_PATH, () => {
        // The limits come while the file is on its way.
        if (above !== undefined) {
          const maxFileSizeBytes = upload.file.size + above;
          requests.setQueryData(UPLOAD_LIMITS_KEY, { ...uploadLimits, maxFileSizeBytes });
        }
        return new HttpResponse(body && JSON.stringify(body), { status: 413 });
      }),
    );
    const { result } = renderTheUpload(requests);

    const refused = await act(() => result.current.mutateAsync(upload).catch((error) => error));

    const meta = requests.getMutationCache().getAll().at(-1)!.meta!;
    expect(
      refusalOfALeftForm(refused, meta.nameOfTheForm!, meta.valuesOfTheTexts!(upload, requests)),
    ).toMatch(said);
  }
});

it.each([
  [
    'the server itself has failed',
    () => HttpResponse.json(problem(500, 'common.internal'), { status: 500 }),
    500,
  ],
  [
    'the server itself is behind the answer 504',
    () => HttpResponse.json(problem(504, 'common.internal'), { status: 504 }),
    504,
  ],
  ['a server on the way takes nothing now', () => new HttpResponse(null, { status: 503 }), 503],
])('leaves a failure as it is when %s', async (_, answer, status) => {
  silenceTheErrorLog();
  server.use(http.post(MATERIALS_PATH, answer));
  const { result } = renderTheUpload();

  const failure = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(failure).toMatchObject({ status });
  expect((failure as ApiError).problem?.code).not.toBe('upload.outcome-unknown');
});

it.each([
  ['the first token', []],
  ['a new token', ['XSRF-TOKEN=out-of-date; Path=/']],
])('tells a connection lost before the file has gone as such: with %s', async (_, cookies) => {
  silenceTheErrorLog();
  cookies.forEach((cookie) => {
    document.cookie = cookie;
  });
  server.use(
    http.get(LANGUAGES_PATH, () => HttpResponse.error()),
    http.post(MATERIALS_PATH, () => HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 })),
  );
  const { result } = renderTheUpload();

  const failure = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(failure).toMatchObject({ status: NETWORK_FAILURE, problem: null });
});

it.each([
  ['the first token', [], 403, 'auth.forbidden'],
  ['a new token', ['XSRF-TOKEN=out-of-date; Path=/'], 403, 'auth.forbidden'],
  ['the first token', [], 413, 'common.too-large'],
  ['a new token', ['XSRF-TOKEN=out-of-date; Path=/'], 413, 'common.too-large'],
])(
  'does not call a refusal of %s one of the file or of the role: %j %i',
  async (_, cookies, status, code) => {
    silenceTheErrorLog();
    cookies.forEach((cookie) => {
      document.cookie = cookie;
    });
    server.use(
      http.get(LANGUAGES_PATH, () => HttpResponse.json(problem(status, code), { status })),
      http.post(MATERIALS_PATH, () =>
        HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 }),
      ),
    );
    const { result } = renderTheUpload();

    const failure = await act(() => result.current.mutateAsync(upload).catch((error) => error));

    expect(failure).toMatchObject({ status, problem: { code } });
  },
);

it('is not sent again when it is taken back while a new token is asked for', async () => {
  document.cookie = 'XSRF-TOKEN=out-of-date; Path=/';
  const token = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http.get(LANGUAGES_PATH, async () => {
      await token.held();
      document.cookie = 'XSRF-TOKEN=in-time; Path=/';
      return HttpResponse.json([]);
    }),
    http.post(MATERIALS_PATH, () => {
      sent += 1;
      return HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 });
    }),
  );
  const { result } = renderTheUpload();
  act(() => result.current.mutate(upload));
  await waitFor(() => expect(token.asked()).toBe(1));

  act(() => void takeBack('material-upload'));
  token.letItGo();

  await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
  expect(sent).toBe(1);
});

it('does not call the outcome unknown when nothing was sent: the check of the user had a broken answer', async () => {
  silenceTheErrorLog();
  vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  let sent = 0;
  server.use(
    http.get(ME_PATH, () => new HttpResponse('{"email":', { status: 200 })),
    http.post(MATERIALS_PATH, () => {
      sent += 1;
      return HttpResponse.json(material, { status: 201 });
    }),
  );
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const { result } = renderTheUpload(requests);

  const failure = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(failure).toBeInstanceOf(SyntaxError);
  expect(sent).toBe(0);
});

it.each([
  ['before the first sending', 'XSRF-TOKEN=a-token; Path=/', 0],
  ['before the second sending', 'XSRF-TOKEN=out-of-date; Path=/', 1],
])(
  'does not call a refusal to say who is signed in one of the role: %s',
  async (_, cookie, posts) => {
    silenceTheErrorLog();
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    document.cookie = cookie;
    let sent = 0;
    let asked = 0;
    server.use(
      http.get(ME_PATH, () => {
        asked += 1;
        return asked > posts
          ? HttpResponse.json(problem(403, 'auth.forbidden'), { status: 403 })
          : HttpResponse.json(teacher);
      }),
      http.get(LANGUAGES_PATH, () => {
        document.cookie = 'XSRF-TOKEN=in-time; Path=/';
        return HttpResponse.json([]);
      }),
      http.post(MATERIALS_PATH, () => {
        sent += 1;
        return HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    const { result } = renderTheUpload(requests);

    const failure = await act(() => result.current.mutateAsync(upload).catch((error) => error));

    expect(failure).toMatchObject({ status: 403, problem: { code: 'auth.forbidden' } });
    expect(sent).toBe(posts);
  },
);

it('sends nothing for a user who has left while the file was looked at', async () => {
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  let sent = 0;
  server.use(
    http.post(MATERIALS_PATH, () => {
      sent += 1;
      return HttpResponse.json(material, { status: 201 });
    }),
  );
  const look = anAnswerHeldBack();
  const file = new File(['%PDF'], 'Travel.pdf', { type: 'application/pdf' });
  file.slice = () =>
    Object.assign(new Blob(), { arrayBuffer: () => look.held().then(() => new ArrayBuffer(1)) });
  const { result, unmount } = renderHook(
    () => {
      useNotSentAfterLeaving('material-upload', () => {});
      return useUploadMaterial();
    },
    { wrapper: ({ children }) => withRequests(children) },
  );
  const ended = result.current.mutateAsync({ ...upload, file }).catch((error: unknown) => error);
  await waitFor(() => expect(look.asked()).toBe(1));

  unmount();
  look.letItGo();

  expect(await ended).toBeInstanceOf(ActionTakenBack);
  expect(sent).toBe(0);
});

it.each([
  [413, 'material.file-too-large', null],
  [400, 'material.no-text-layer', null],
  [400, 'common.bad-request', null],
  [415, 'material.unreadable-file', null],
  [403, 'auth.forbidden', 60],
  [429, 'common.too-many-requests', 60],
  [503, 'common.unavailable', 60],
])('leaves the time to wait out only for what was sent: %i %s', async (status, code, seconds) => {
  silenceTheErrorLog();
  server.use(
    http.post(MATERIALS_PATH, () =>
      HttpResponse.json(problem(status, code), { status, headers: { 'Retry-After': '60' } }),
    ),
  );
  const { result } = renderTheUpload();

  const refused = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(refused).toMatchObject({ status, retryAfterSeconds: seconds });
});

it('leaves a failure that the server has not described as it is', async () => {
  silenceTheErrorLog();
  server.use(http.post(MATERIALS_PATH, () => new HttpResponse(null, { status: 403 })));
  const { result } = renderTheUpload();

  const refused = await act(() => result.current.mutateAsync(upload).catch((error) => error));

  expect(refused).toMatchObject({ status: 403, problem: null });
});

it.each([
  ['en', 'Upload material: It did not work. Refresh the page and upload the file again.'],
  ['ru', 'Загрузить материал: Не получилось. Обновите страницу и загрузите файл снова.'],
])('tells in %s what to do when the kind of the sent data is not taken', async (language, said) => {
  await i18n.changeLanguage(language);

  const error = new ApiError(415, problem(415, 'upload.type-refused'));

  expect(refusalOfALeftForm(error, 'library:upload.title')).toBe(said);
});

it('tells a user who has left the form that the role may not upload', () => {
  const error = new ApiError(403, problem(403, 'upload.role-refused'));

  expect(refusalOfALeftForm(error, 'library:upload.title')).toBe(
    'Upload material: Uploading is not available in your current role. Refresh the page.',
  );
});
