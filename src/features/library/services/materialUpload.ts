import { type QueryClient, useMutation } from '@tanstack/react-query';
import type {
  MaterialResponse,
  MaterialUploadRequest,
  UploadLimitsResponse,
} from '../../../shared/models/api';
import type { Role } from '../../../shared/models/role';
import { takeTheChangeOfTheLinks } from '../../../shared/services/learningLinks';
import { tellTheChangeOfTheLinks } from '../../../shared/services/otherTabs';
import { owned } from '../../../shared/services/owner';
import {
  ApiError,
  isApiError,
  NETWORK_FAILURE,
  request,
  SERVER_ERROR,
  UnreadableAnswer,
} from '../../../shared/services/request';
import { RefusedHere } from '../../../shared/services/refusals';
import { windowOf } from '../../../shared/services/toastHost';
import { useToasts } from '../../../shared/services/toasts';
import { fileFault } from './fileCheck';
import { rememberTheStudyLanguage } from './studyLanguages';
import { UPLOAD_LIMITS_KEY, valuesOfTheLimits } from './uploadLimits';

// Every list of the materials of the user starts with this key.
export const MATERIALS_KEY = ['materials'];

// The materials have changed. A reading on its way, as of the next page the user has asked for, is not broken off:
// it may have been answered before the change, so all is read once more after it.
export async function readTheMaterialsAgain(client: QueryClient): Promise<void> {
  const all = { queryKey: MATERIALS_KEY };
  const isOnItsWay = client.isFetching(all) > 0;
  await client.invalidateQueries(all, { cancelRefetch: false });
  if (isOnItsWay) {
    await client.invalidateQueries(all, { cancelRefetch: false });
  }
}

export type Upload = {
  file: File;
  level: string;
  studyLanguage: string;
  // The role the user is in at the press: a teacher uploads for the students, a learner for the own practice.
  role: Role | null;
};

// The browser itself writes the type of a form with a file and the border between its parts.
function formOf({ file, level, studyLanguage, role }: Upload): FormData {
  // Checked against the description of the server: a field renamed or taken away there stops the build here.
  const fields = {
    file,
    level,
    studyLanguage,
    audience: role === 'teacher' ? 'students' : 'self',
    // Sent only after "Yes, upload" in the window about the rights.
    rightsConfirmed: 'true',
  } satisfies MaterialUploadRequest;
  const form = new FormData();
  Object.entries(fields).forEach(([name, value]) => form.append(name, value));
  return form;
}

const limitsKnown = (client: QueryClient) =>
  client.getQueryData<UploadLimitsResponse>(UPLOAD_LIMITS_KEY);

const CREATED = 201;
const TOO_LARGE = 413;
const CONFLICT = 409;
// Said before anything is taken: the server is not there now.
const UNAVAILABLE = 503;

// The names this screen has words of its own for, by the general names of the server.
const NAMES_OF_THE_UPLOAD = new Map([
  ['auth.forbidden', 'upload.role-refused'],
  // The general words speak of a hidden character in a text, and no text is typed here.
  ['common.bad-request', 'upload.refused'],
  ['common.unsupported-media-type', 'upload.type-refused'],
]);

function nameOfTheRefusal(
  { status, problem }: ApiError,
  file: File,
  limits: UploadLimitsResponse | undefined,
): string | undefined {
  if (status === TOO_LARGE) {
    // The number is named only for a file over the limit known here: another limit may be of a server on the way.
    return fileFault(file, limits) ?? 'material.size-refused';
  }
  return problem === null ? undefined : (NAMES_OF_THE_UPLOAD.get(problem.code) ?? problem.code);
}

function inTheWordsOfTheUpload(error: unknown, file: File, client: QueryClient): unknown {
  const code = isApiError(error) ? nameOfTheRefusal(error, file, limitsKnown(client)) : undefined;
  if (!isApiError(error) || code === undefined) {
    return error;
  }
  const { status, message, problem, retryAfterSeconds } = error;
  return new ApiError(
    status,
    { requestId: '', title: 'Refused', ...problem, code, detail: message, status },
    error,
    retryAfterSeconds,
  );
}

// Looked at right before each sending: the file may have waited for the network, for the token or for a second try.
// The browser gives no more of a file changed or deleted since it was chosen, and the upload would only be not confirmed.
async function lookAtTheFile(file: File, client: QueryClient): Promise<void> {
  try {
    await file.slice(0, 1).arrayBuffer();
  } catch (error) {
    throw new RefusedHere('material.file-changed', { cause: error });
  }
  // The limits may have come meanwhile.
  const fault = fileFault(file, limitsKnown(client));
  if (fault !== null) {
    throw new RefusedHere(fault);
  }
}

// The answer 201 with the number of the material is the proof that it is saved. No other field is asked for: a server
// newer than this page may name them differently, and a saved material must not be told as not confirmed.
function isASavedMaterial(status: number, body: unknown): boolean {
  const id = (body as Partial<MaterialResponse> | undefined)?.id;
  return status === CREATED && typeof id === 'string' && id.trim() !== '';
}

// Not a refusal: the file has gone, and either nothing has come back, or a server on the way has answered in place
// of ours without a word of it, or an answer of a success cannot be read.
function mayBeSaved(error: unknown): boolean {
  return (
    error instanceof UnreadableAnswer ||
    (isApiError(error) &&
      (error.status === NETWORK_FAILURE ||
        // As 502, 504 or 524: the one on the way has given up waiting, and the server may still carry the upload out.
        (error.status >= SERVER_ERROR && error.status !== UNAVAILABLE && error.problem === null)))
  );
}

// The material may be saved or not, and nothing is sent again by itself. Told by the form, or in a message to a user
// who has left it, as a refusal of the server.
class OutcomeUnknown extends ApiError {
  constructor(cause: unknown) {
    super(
      CONFLICT,
      {
        code: 'upload.outcome-unknown',
        detail: 'Nothing confirms that the material is saved.',
        requestId: '',
        status: CONFLICT,
        title: 'Not known whether it is saved',
      },
      cause,
    );
  }
}

export function useUploadMaterial() {
  return useMutation({
    ...owned(
      async (upload: Upload, asked, client) => {
        let sent = false;
        let unconfirmed: OutcomeUnknown | null = null;
        try {
          await request<MaterialResponse>(
            '/api/v1/materials',
            { method: 'POST', body: formOf(upload) },
            {
              ...asked,
              isExpected: isASavedMaterial,
              beforeSending: async () => {
                await asked.beforeSending(() => lookAtTheFile(upload.file, client));
                sent = true;
              },
              onRefusedToken: () => {
                sent = false;
                asked.onRefusedToken();
              },
            },
          );
        } catch (error) {
          // Refused before it has gone, as the token or the answer "who am I": that says nothing of the file.
          if (!sent) {
            throw error;
          }
          if (!mayBeSaved(error)) {
            throw inTheWordsOfTheUpload(error, upload.file, client);
          }
          unconfirmed = new OutcomeUnknown(error);
        }
        // The material is saved, or may be: what is read after it neither holds the result back nor changes it.
        void readTheMaterialsAgain(client);
        // The first material for oneself opens a learning link of its own, and Today asks which links there are.
        if (upload.role !== 'teacher') {
          void takeTheChangeOfTheLinks(client);
          tellTheChangeOfTheLinks();
        }
        if (unconfirmed !== null) {
          throw unconfirmed;
        }
        rememberTheStudyLanguage(upload.studyLanguage);
      },
      { action: 'material-upload' },
    ),
    // Told also to the user who has stayed: the library that opens does not name the new material yet.
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone('library:upload.done', windowOf(context)),
    meta: {
      refusalShownByForm: true,
      nameOfTheForm: 'library:upload.title',
      valuesOfTheTexts: (_sent, client) => valuesOfTheLimits(limitsKnown(client)),
    },
  });
}
