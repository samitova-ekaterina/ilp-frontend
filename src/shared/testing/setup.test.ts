import { http, HttpResponse, delay } from 'msw';
import { expect, it } from 'vitest';
import { request } from '../services/request';
import { requestsTo } from './requests';
import { server } from './server';

// The two tests go in this order: the first leaves a request on its way, the second must not get it as unprepared.
let answered = false;

it('leaves a request without waiting for its answer', () => {
  server.use(
    http.get('/api/v1/slow', async () => {
      await delay(100);
      answered = true;
      return HttpResponse.json({ slow: true });
    }),
  );

  void request('/api/v1/slow');

  expect(answered).toBe(false);
});

it('gets nothing of the request the test before left: the setup waited for its answer', () => {
  expect(answered).toBe(true);
});

// In this order too: the requests written down by a test end with it.
const LANGUAGES = '/api/v1/languages';
let ofTheFirst: string[] = [];

it('writes down the requests of its own test', async () => {
  ofTheFirst = requestsTo(LANGUAGES);

  await request(`${LANGUAGES}?first`);

  expect(ofTheFirst).toEqual(['?first']);
});

it('writes down nothing more for the test before', async () => {
  const own = requestsTo(LANGUAGES);

  await request(`${LANGUAGES}?second`);

  expect(own).toEqual(['?second']);
  expect(ofTheFirst).toEqual(['?first']);
});
