import { http, HttpResponse, delay } from 'msw';
import { expect, it } from 'vitest';
import { request } from '../services/request';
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
