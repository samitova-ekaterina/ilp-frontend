import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import i18n from 'i18next';
import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';
import { forgetTheMissingTexts, startI18n } from '../i18n/i18n';
import { rememberTheAcceptedAction } from '../services/acceptedAction';
import { forgetTheCorrections } from '../services/me';
import { forgetTheActions } from '../services/actions';
import { startAnotherSession } from '../services/request';
import { forgetThePauses } from '../services/shownRefusal';
import { useCurrentRole } from '../services/currentRole';
import { useToasts } from '../services/toasts';
import { takeTheFilesOfNode } from './files';
import { installScreenWidth, setWideScreen } from './screenWidth';
import { server } from './server';
import { installSight } from './sight';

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

// jsdom draws nothing, so there is nowhere to scroll: the end-to-end tests measure what the page brings into sight.
Element.prototype.scrollIntoView ??= () => {};

installScreenWidth();
installSight();
await takeTheFilesOfNode();

let unpreparedRequests: string[] = [];

// Requests a test has sent that have not had their answer yet.
const unanswered = new Set<string>();
const LONGEST_WAIT_MS = 2000;
const STEP_MS = 10;

// A request a test left on its way still gets the answer that test prepared, instead of failing the next test.
async function untilEveryRequestIsAnswered(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let waited = 0; unanswered.size > 0 && waited < LONGEST_WAIT_MS; waited += STEP_MS) {
    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }
}

beforeAll(async () => {
  server.listen({
    onUnhandledFrame: async ({ frame, defaults }) => {
      unpreparedRequests.push(await frame.getUnhandledMessage());
      defaults.error();
    },
  });
  server.events.on('request:start', ({ request, requestId }) => {
    unanswered.add(requestId);
    // One the page has withdrawn gets no answer, and no test waits for it.
    request.signal.addEventListener('abort', () => unanswered.delete(requestId));
  });
  server.events.on('request:end', ({ requestId }) => unanswered.delete(requestId));
  await startI18n();
});

afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await untilEveryRequestIsAnswered();
  server.resetHandlers();
  // What one test has put into the browser does not reach the next test: the remembered language and role, the cookies, the messages and their timers.
  localStorage.clear();
  for (const cookie of document.cookie.split('; ')) {
    document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
  }
  useToasts.getState().clear();
  useCurrentRole.setState({ role: null, section: null });
  rememberTheAcceptedAction(null);
  startAnotherSession();
  forgetTheActions();
  forgetThePauses();
  forgetTheCorrections();
  forgetTheMissingTexts();
  setWideScreen(false);
  await i18n.changeLanguage('en');
  // A request no test has prepared an answer for fails the test, also a test that expects a failure of the network.
  const unprepared = unpreparedRequests;
  unpreparedRequests = [];
  expect(unprepared).toEqual([]);
});

afterAll(() => {
  server.close();
});
