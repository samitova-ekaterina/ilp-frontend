import { useQuery } from '@tanstack/react-query';
import type { FindAllResponse } from '../models/api';
import type { Language } from '../models/language';
import { request } from './request';

// The list of languages is the same for every user, so it outlives a sign-out.
export const LANGUAGES_KEY = ['languages'];

function fetchLanguages(): Promise<Language[]> {
  return request<FindAllResponse>('/api/v1/languages');
}

// The name of a language in the language of the screen; the server names the languages in English only.
export function languageName({ code, name }: Language, language: string): string {
  const names = new Intl.DisplayNames([language], { type: 'language', fallback: 'none' });
  const translated = names.of(code) ?? name;
  return translated.charAt(0).toLocaleUpperCase(language) + translated.slice(1);
}

// A page that shows a failure of the list in its own place says so, and no message at the top repeats it.
export function useLanguages({ failureShownByThePage = false } = {}) {
  return useQuery({
    queryKey: LANGUAGES_KEY,
    queryFn: fetchLanguages,
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage },
  });
}
