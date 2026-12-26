import { type ReactNode, use } from 'react';
import { bringTheTexts, isReadAsChosen } from '../shared/i18n/i18n';

// The texts asked for by the page open now: a failure is kept as long as the page is open, and not asked about again.
const asked = new Map<string, Promise<void>>();

// Another page has been opened: what has not come for the last one is asked for anew when it is needed.
export function forgetTheTextsAskedFor(): void {
  asked.clear();
}

function theTexts(section: string): Promise<void> | undefined {
  if (!asked.has(section) && !isReadAsChosen(section)) {
    asked.set(section, bringTheTexts(section));
  }
  return asked.get(section);
}

// Without its texts a page would show their names in place of words, so it fails as a page whose code has not come.
export function TextsOfThePage({ section, children }: { section: string; children: ReactNode }) {
  const texts = theTexts(section);
  if (texts !== undefined) {
    use(texts);
  }
  return children;
}
