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
import { ApiError, isApiError, request } from '../../../shared/services/request';
import { RefusedHere } from '../../../shared/services/refusals';
import { windowOf } from '../../../shared/services/toastHost';
import { useToasts } from '../../../shared/services/toasts';
import { fileFault } from './fileCheck';
import { rememberTheStudyLanguage } from './studyLanguages';
import { UPLOAD_LIMITS_KEY, valuesOfTheLimits } from './uploadLimits';

// Every list of the materials of the user starts with this key.
export const MATERIALS_KEY = ['materials'];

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

const TOO_LARGE = 413;

// The name this screen has the words for, where the server gives none or a general one.
function nameOfTheRefusal({ status, problem }: ApiError): string | null {
  if (status === TOO_LARGE) {
    // No number is named: the limit may be of a server on the way or changed since. A file over the limit known
    // here is told so by the form itself, whenever that limit comes.
    return 'material.size-refused';
  }
  if (problem?.code === 'auth.forbidden') {
    return 'upload.role-refused';
  }
  // The general words speak of a hidden character in a text, and no text is typed here.
  return problem?.code === 'common.bad-request' ? 'upload.refused' : null;
}

function inTheWordsOfTheUpload(error: unknown): unknown {
  const code = isApiError(error) ? nameOfTheRefusal(error) : null;
  if (!isApiError(error) || code === null) {
    return error;
  }
  const { status, message, problem, retryAfterSeconds } = error;
  return new ApiError(
    status,
    { requestId: '', title: 'Refused', ...problem, code, detail: message, status },
    error,
    // A pause does not make a file smaller, and it would keep the refusal beside the next file.
    status === TOO_LARGE ? null : retryAfterSeconds,
  );
}

// Looked at right before each sending: the file may have waited for the network, for the token or for a second try.
// The browser gives no more of a file changed or deleted since it was chosen, and the sending would fail as a lost connection.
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

export function useUploadMaterial() {
  return useMutation({
    ...owned(
      async (upload: Upload, asked, client) => {
        try {
          await request<MaterialResponse>(
            '/api/v1/materials',
            { method: 'POST', body: formOf(upload) },
            {
              ...asked,
              // The look takes time, so who is signed in and whether the user has stayed are checked after it.
              beforeSending: async () => {
                await lookAtTheFile(upload.file, client);
                await asked.beforeSending?.();
              },
            },
          );
        } catch (error) {
          throw inTheWordsOfTheUpload(error);
        }
        rememberTheStudyLanguage(upload.studyLanguage);
        // The material is saved: what is read after it neither holds the success back nor takes it away.
        void client.invalidateQueries({ queryKey: MATERIALS_KEY });
        // The first material for oneself opens a learning link of its own, and Today asks which links there are.
        if (upload.role !== 'teacher') {
          void takeTheChangeOfTheLinks(client);
          tellTheChangeOfTheLinks();
        }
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
