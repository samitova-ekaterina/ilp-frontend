import { readFile } from 'node:fs/promises';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { FindAllResponse, Problem } from '../models/api';

export const LANGUAGES_PATH = '/api/v1/languages';

export const languages: FindAllResponse = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
];

export function problem(status: number, code: string): Problem {
  return {
    code,
    detail: `The prepared answer ${status}.`,
    requestId: 'prepared-request',
    status,
    title: code,
  };
}

// The files of interface texts are given to the tests as they are, so a test sees the texts a person sees.
const interfaceTexts = http.get('/locales/:language/:file', async ({ params }) => {
  try {
    const text = await readFile(`public/locales/${params.language}/${params.file}`, 'utf8');
    return HttpResponse.json(JSON.parse(text));
  } catch {
    return new HttpResponse(null, { status: 404 });
  }
});

export const server = setupServer(
  interfaceTexts,
  http.get(LANGUAGES_PATH, () => HttpResponse.json(languages)),
);
