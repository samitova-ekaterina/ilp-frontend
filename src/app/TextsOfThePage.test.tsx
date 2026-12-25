import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { expect, it, vi } from 'vitest';
import { server } from '../shared/testing/server';
import { forgetTheTextsAskedFor, TextsOfThePage } from './TextsOfThePage';

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <p>The page did not open</p> : this.props.children;
  }
}

function Page({ section }: { section: string }) {
  const { t } = useTranslation(section);
  return <p>{t('title')}</p>;
}

// React goes on with a page that waits only inside an act that is waited for too.
function openThePage(section: string) {
  return act(async () =>
    render(
      <Boundary>
        <Suspense fallback={<p>Loading</p>}>
          <TextsOfThePage section={section}>
            <Page section={section} />
          </TextsOfThePage>
        </Suspense>
      </Boundary>,
    ),
  );
}

it('shows the page once its texts have come', async () => {
  server.use(
    http.get('*/locales/en/texts-one.json', () => HttpResponse.json({ title: 'A title' })),
  );
  await openThePage('texts-one');

  expect(await screen.findByText('A title')).toBeVisible();
});

it('fails instead of the names of the texts, and asks for them again only after another page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let questions = 0;
  let there = false;
  server.use(
    http.get('*/locales/en/texts-two.json', () => {
      questions += 1;
      return there
        ? HttpResponse.json({ title: 'A title' })
        : new HttpResponse(null, { status: 404 });
    }),
  );
  const first = await openThePage('texts-two');
  expect(await screen.findByText('The page did not open')).toBeVisible();
  expect(questions).toBe(1);
  first.unmount();

  there = true;
  const second = await openThePage('texts-two');
  expect(await screen.findByText('The page did not open')).toBeVisible();
  expect(questions).toBe(1);
  second.unmount();

  forgetTheTextsAskedFor();
  await openThePage('texts-two');
  expect(await screen.findByText('A title')).toBeVisible();
  await waitFor(() => expect(questions).toBe(2));
  vi.restoreAllMocks();
});
