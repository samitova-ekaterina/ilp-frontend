import { useQuery } from '@tanstack/react-query';
import type { LanguageResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';

const STUDY_LANGUAGES_KEY = ['study-languages'];
const LAST_STUDY_LANGUAGE = 'ilp.study-language';

// Only the languages a material may be uploaded in now.
export function useStudyLanguages() {
  return useQuery({
    queryKey: STUDY_LANGUAGES_KEY,
    queryFn: () => request<LanguageResponse[]>('/api/v1/study-languages'),
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}

// A browser may refuse to keep anything, in a private window for example: then nothing is remembered.
function lastStudyLanguage(): string | null {
  try {
    return localStorage.getItem(LAST_STUDY_LANGUAGE);
  } catch {
    return null;
  }
}

// Only the code of the language is kept on the device, for the next upload from it.
export function rememberTheStudyLanguage(code: string): void {
  try {
    localStorage.setItem(LAST_STUDY_LANGUAGE, code);
  } catch {
    // Nothing to do: the next upload starts with the first language of the list.
  }
}

// The language the form opens with: of the last upload from this device while it is still offered, or the first one.
export function firstStudyLanguage(offered: readonly LanguageResponse[]): string {
  const last = lastStudyLanguage();
  return (offered.find(({ code }) => code === last) ?? offered.at(0))?.code ?? '';
}
