import { useSyncExternalStore } from 'react';

// The same width as in the styles: from it the menu stands on the left and the profile has two columns.
const WIDE = '(min-width: 768px)';

function subscribe(changed: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches);
}
