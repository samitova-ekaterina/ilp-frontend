import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import i18n from 'i18next';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { startI18n } from '../i18n/i18n';
import { useCurrentRole } from '../services/currentRole';
import { useToasts } from '../services/toasts';
import { server } from './server';

// A slow machine gets time to draw a page; a fast one does not wait: the tests go on as soon as the page is there.
configure({ asyncUtilTimeout: 2000 });

// jsdom has no showModal and close of a window; the stand-in sets and takes away the open attribute, as a browser does.
if (!('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
}

let unpreparedRequests: string[] = [];

beforeAll(async () => {
  server.listen({
    onUnhandledFrame: async ({ frame, defaults }) => {
      unpreparedRequests.push(await frame.getUnhandledMessage());
      defaults.error();
    },
  });
  await startI18n();
});

afterEach(async () => {
  cleanup();
  server.resetHandlers();
  // What one test has put into the browser does not reach the next test: the remembered language and role, the cookies, the messages and their timers.
  localStorage.clear();
  for (const cookie of document.cookie.split('; ')) {
    document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
  }
  useToasts.getState().clear();
  useCurrentRole.setState({ role: null, section: null });
  await i18n.changeLanguage('en');
  // A request no test has prepared an answer for fails the test, also a test that expects a failure of the network.
  const unprepared = unpreparedRequests;
  unpreparedRequests = [];
  expect(unprepared).toEqual([]);
});

afterAll(() => {
  server.close();
});
