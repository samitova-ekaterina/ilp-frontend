import { create } from 'zustand';
import { uniqueName } from './uniqueName';
import type { Refusal } from './refusals';
import { useToastHost } from './toastHost';

export type ToastMessage = 'errors.network' | 'errors.server' | 'errors.unexpected';

// A refusal the server has named a reason for is shown with the text of that reason, the message is its spare text.
type ErrorToast = {
  id: string;
  kind: 'error';
  message: ToastMessage;
  refusal?: Refusal;
  // The window the action of the message was started in, or nothing for the page.
  window: symbol | null;
};

// The timer stays with its message, so removing the message stops its count too.
// A message behind an open window has no timer yet: its time is counted from when it can be seen.
type DoneToast = {
  id: string;
  kind: 'done';
  text: string;
  timer: ReturnType<typeof setTimeout> | null;
  // A message of a success has no reason of a refusal.
  refusal?: never;
  window: symbol | null;
};

export type Toast = ErrorToast | DoneToast;

// What the message says is seen on the changed screen too, so it may leave by itself (WCAG 2.2.1).
export const DONE_SHOWN_MS = 5000;

type ToastState = {
  toasts: Toast[];
  show: (message: ToastMessage, refusal?: Refusal, window?: symbol | null) => void;
  showDone: (text: string, window?: symbol | null) => void;
  hide: (message: ToastMessage) => void;
  dismiss: (id: string) => void;
  clear: () => void;
};

function stopTimerOf(toast: Toast | undefined) {
  if (toast?.kind === 'done') {
    clearTimeout(toast.timer ?? undefined);
  }
}

// A message is seen in the upper window it was started in, or on the page when no window is open.
function isSeen(window: symbol | null): boolean {
  const opening = useToastHost.getState().opening;
  return opening === null || opening === window;
}

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show: (message, refusal, window = null) =>
    set((state) => {
      // A message of another window is another message: each stays where its action was started.
      const isTheSame = (toast: Toast): toast is ErrorToast =>
        toast.kind === 'error' &&
        toast.message === message &&
        (toast.refusal?.code ?? null) === (refusal?.code ?? null) &&
        toast.window === window;
      // A repeated refusal keeps its one message, with the time to wait of the latest answer.
      return state.toasts.some(isTheSame)
        ? {
            toasts: state.toasts.map((toast) => (isTheSame(toast) ? { ...toast, refusal } : toast)),
          }
        : {
            toasts: [
              ...state.toasts,
              { id: uniqueName(), kind: 'error', message, refusal, window },
            ],
          };
    }),
  showDone: (text, window = null) => {
    const shown = get().toasts.find(
      (toast) => toast.kind === 'done' && toast.text === text && toast.window === window,
    );
    // The same text again keeps its one message and starts the count of its time again.
    stopTimerOf(shown);
    const id = shown?.id ?? uniqueName();
    const timer = isSeen(window) ? setTimeout(() => get().dismiss(id), DONE_SHOWN_MS) : null;
    set((state) => ({
      toasts: shown
        ? state.toasts.map((toast) => (toast.id === id ? { ...toast, timer } : toast))
        : [...state.toasts, { id, kind: 'done', text, timer, window }],
    }));
  },
  hide: (message) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.kind !== 'error' || toast.message !== message),
    })),
  dismiss: (id) => {
    stopTimerOf(get().toasts.find((toast) => toast.id === id));
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
  clear: () => {
    get().toasts.forEach(stopTimerOf);
    set({ toasts: [] });
  },
}));

// A window has closed or opened: a message that can be seen now starts the count of its time.
useToastHost.subscribe(() => {
  const { toasts, dismiss } = useToasts.getState();
  toasts.forEach((waiting) => {
    if (waiting.kind === 'done' && waiting.timer === null && isSeen(waiting.window)) {
      const timer = setTimeout(() => dismiss(waiting.id), DONE_SHOWN_MS);
      useToasts.setState((state) => ({
        toasts: state.toasts.map((toast) =>
          toast.id === waiting.id ? { ...toast, timer } : toast,
        ),
      }));
    }
  });
});
