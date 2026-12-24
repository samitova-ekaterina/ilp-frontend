import type { BrowserContext, Page } from '@playwright/test';

// Answered: the application has received the answer. Over: there is nothing more to wait for, also after a failure.
type Kept = { path: string; answered: boolean; over: boolean; reading: number };

// Playwright sees an answer when it reaches the browser, before the application has done anything with it.
// This keeps each request of the page: whether the application has received its answer and finished reading it.
export async function keepTheAnswers(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const kept: Kept[] = [];
    Object.assign(window, { keptAnswers: kept });
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const address = input instanceof Request ? input.url : input;
      const path = new URL(address, window.location.href).pathname;
      const one = { path, answered: false, over: false, reading: 0 };
      kept.push(one);
      let answer: Response;
      try {
        answer = await send(input, init);
        one.answered = true;
      } finally {
        one.over = true;
      }
      for (const way of ['json', 'text'] as const) {
        const read = answer[way].bind(answer) as () => Promise<never>;
        answer[way] = async () => {
          one.reading += 1;
          try {
            return await read();
          } finally {
            one.reading -= 1;
          }
        };
      }
      return answer;
    };
  });
}

function usedAnswers(page: Page, path: string): Promise<number> {
  return page.evaluate(async (wanted) => {
    // What follows from an answer at once has followed by the next turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { keptAnswers } = window as unknown as { keptAnswers: Kept[] };
    return keptAnswers.filter(
      ({ path: its, answered, reading }) => its === wanted && answered && reading === 0,
    ).length;
  }, path);
}

// Lets an answer held back go and waits until the application has used it: only then a test may say what did not follow.
export async function untilUsed(page: Page, path: string, letGo: () => unknown): Promise<void> {
  const before = await usedAnswers(page, path);
  await letGo();
  while ((await usedAnswers(page, path)) <= before) {
    // The end of the test, if the answer never comes, is its own limit of time.
  }
}

// Waits until the application has used every answer it was waiting for and has asked for nothing more, however late
// an answer is: only then a test may say what was not sent. An answer the test itself still holds back is named.
// What waits for a timer, as a repeated request, or for a message of another tab is not known here.
export async function everythingHasGone(page: Page, held?: RegExp): Promise<void> {
  const isWaiting = () =>
    page.evaluate(async (ofTheTest) => {
      const { keptAnswers } = window as unknown as { keptAnswers: Kept[] };
      const waits = () =>
        keptAnswers.some(
          ({ path, over, reading }) =>
            (!over || reading > 0) && !(ofTheTest && new RegExp(ofTheTest).test(path)),
        );
      const before = keptAnswers.length;
      const waited = waits();
      await new Promise((resolve) => setTimeout(resolve, 0));
      return waited || waits() || keptAnswers.length > before;
    }, held?.source);
  while (await isWaiting()) {
    // The end of the test, if an answer never comes, is its own limit of time.
  }
  // A request sent before this one has reached the test by the time this one is answered.
  await page.evaluate(() => fetch('/api/v1/languages').then((answer) => answer.text()));
}

// The messages of the other tabs that have reached this one.
export async function countTheMessages(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const kept = { messages: 0 };
    Object.assign(window, { kept });
    new BroadcastChannel('ilp.user').addEventListener('message', () => {
      kept.messages += 1;
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { kept: { messages: number } }).kept.messages);
}
