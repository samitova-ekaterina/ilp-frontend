import { useMutation } from '@tanstack/react-query';
import type { MaterialResponse, UploadLimitsResponse } from '../../../shared/models/api';
import type { Role } from '../../../shared/models/role';
import { takeTheChangeOfTheLinks } from '../../../shared/services/learningLinks';
import { tellTheChangeOfTheLinks } from '../../../shared/services/otherTabs';
import { owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';
import { windowOf } from '../../../shared/services/toastHost';
import { useToasts } from '../../../shared/services/toasts';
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
  const form = new FormData();
  form.append('file', file);
  form.append('level', level);
  form.append('studyLanguage', studyLanguage);
  form.append('audience', role === 'teacher' ? 'students' : 'self');
  // Sent only after "Yes, upload" in the window about the rights.
  form.append('rightsConfirmed', 'true');
  return form;
}

export function useUploadMaterial() {
  return useMutation({
    ...owned(
      async (upload: Upload, asked, client) => {
        await request<MaterialResponse>(
          '/api/v1/materials',
          { method: 'POST', body: formOf(upload) },
          asked,
        );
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
      valuesOfTheTexts: (_sent, client) =>
        valuesOfTheLimits(client.getQueryData<UploadLimitsResponse>(UPLOAD_LIMITS_KEY)),
    },
  });
}
