import type { BrowserContext, Page } from '@playwright/test';

type Kept = { path: string; reading: number };

// Playwright sees an answer when it reaches the browser, before the application has done anything with it.
// This keeps, for each answer, whether the application has received it and finished reading it.
export async function keepTheAnswers(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const kept: Kept[] = [];
    Object.assign(window, { keptAnswers: kept });
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const answer = await send(input, init);
      const one = { path: new URL(answer.url).pathname, reading: 0 };
      kept.push(one);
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
    return keptAnswers.filter(({ path: its, reading }) => its === wanted && reading === 0).length;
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
