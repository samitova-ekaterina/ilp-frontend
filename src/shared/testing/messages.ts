import i18n from 'i18next';
import { refusalText } from '../services/refusals';
import { type Toast, useToasts } from '../services/toasts';

function wordsOf(toast: Toast): string {
  if (toast.kind === 'done') {
    return i18n.t(toast.says);
  }
  const words =
    toast.text?.() ?? (toast.refusal ? refusalText(toast.refusal, i18n.t) : i18n.t(toast.message));
  return `error: ${words}`;
}

// The messages at the top of the screen as the user reads them. A test loads their file of texts.
export function shownMessages(): string[] {
  return useToasts.getState().toasts.map(wordsOf);
}
