import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import i18n from 'i18next';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { startI18n } from '../i18n/i18n';
import { useToasts } from '../services/toasts';
import { server } from './server';

// A slow machine gets time to draw a page; a fast one does not wait: the tests go on as soon as the page is there.
configure({ asyncUtilTimeout: 2000 });

beforeAll(async () => {
  // A request no test has prepared an answer for fails the test instead of leaving for the network.
  server.listen({ onUnhandledFrame: 'error' });
  await startI18n();
});

afterEach(async () => {
  cleanup();
  server.resetHandlers();
  useToasts.setState({ toasts: [] });
  await i18n.changeLanguage('en');
});

afterAll(() => {
  server.close();
});
