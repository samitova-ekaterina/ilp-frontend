import { create } from 'zustand';
import type { ActionKey } from './actions';
import { uniqueName } from './uniqueName';
import type { Refusal } from './refusals';
import { useToastHost } from './toastHost';

export type ToastMessage = 'errors.network' | 'errors.server' | 'errors.unexpected';

// What a done action says: the key of the text with its file, so that words already translated do not pass.
export type DoneMessage =
  | 'emailLine.sent'
  | 'refusals.user.email-already-confirmed'
  | 'auth:forgotPassword.sent'
  | `profile:saved.${'name' | 'timeZone' | 'language'}`
  | `profile:${'email' | 'password'}.saved`
  | `profile:${'teach' | 'learn'}.done`
  | 'profile:groups.left'
  | 'library:upload.done'
  | 'library:places.allChecked';

// What a message with an action says and offers.
type ActionNews = 'library:places.excluded';
type ActionOffered = 'library:places.return';

// A refusal the server has named a reason for is shown with the text of that reason, the message is its spare text.
type ErrorToast = {
  id: string;
  kind: 'error';
  message: ToastMessage;
  refusal?: Refusal;
  // The words themselves, when they name the form the user has left: said in the language of the screen.
  text?: () => string;
  // The name of the action refused: asked anew, it takes the message away.
  action?: string;
  // The form it was asked from, when that form shows this refusal itself while it is open.
  shownByTheForm?: symbol;
  // A pause is over by itself, and then nothing asks to wait any more; any other error stays until it is closed.
  timer: ReturnType<typeof setTimeout> | null;
  // The window the action of the message was started in, or nothing for the page.
  window: symbol | null;
};

// The timer stays with its message, so removing the message stops its count too.
// A message behind an open window has no timer yet: its time is counted from when it can be seen.
type DoneToast = {
  id: string;
  kind: 'done';
  // The words are taken when they are shown: in the language of the screen, also after a form left in another one.
  says: DoneMessage;
  timer: ReturnType<typeof setTimeout> | null;
  // A message of a success has no reason of a refusal.
  refusal?: never;
  message?: never;
  action?: never;
  shownByTheForm?: never;
  window: symbol | null;
};

export type Toast = ErrorToast | DoneToast;

// The user is told what has happened and may act on it at once. It is about its page: it stands in the page, over the
// heading, until it is closed or the page is left, and the next one takes its place.
export type ActionMessage = {
  says: ActionNews;
  offers: {
    label: ActionOffered;
    onAct: () => void;
    // It cannot be pressed while one of these is on its way.
    waitsFor: readonly ActionKey[];
  };
};

// What the message says is seen on the changed screen too, so it may leave by itself (WCAG 2.2.1).
export const DONE_SHOWN_MS = 5000;
const SECOND = 1000;

type OfAnAction = Pick<ErrorToast, 'text' | 'action' | 'shownByTheForm'>;

type ToastState = {
  toasts: Toast[];
  show: (message: ToastMessage, refusal?: Refusal, window?: symbol | null, of?: OfAnAction) => void;
  // The form of the action is open again and counts the pause itself.
  leaveThePauseToTheForm: (action: string) => void;
  // The user has stayed on the form: what it shows itself is not told twice.
  leaveTheRefusalToTheForm: (form: symbol) => void;
  // What was told of one action, or of every action, is no news any more.
  forgetTheRefusals: (action?: string) => void;
  showDone: (says: DoneMessage, window?: symbol | null) => void;
  offered: (ActionMessage & { id: string }) | null;
  offer: (message: ActionMessage | null) => void;
  hide: (message: ToastMessage) => void;
  dismiss: (id: string) => void;
  clear: () => void;
};

function stopTimerOf(toast: Toast | undefined) {
  clearTimeout(toast?.timer ?? undefined);
}

// A message is seen in the upper window it was started in, or on the page when no window is open.
function isSeen(window: symbol | null): boolean {
  const opening = useToastHost.getState().opening;
  return opening === null || opening === window;
}

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show: (message, refusal, window = null, { text, action, shownByTheForm }: OfAnAction = {}) => {
    // A message of another window is another message: each stays where its action was started.
    // A repeated refusal keeps its one message, with the time to wait of the latest answer.
    const shown = get().toasts.find(
      (toast) =>
        toast.kind === 'error' &&
        toast.message === message &&
        (toast.refusal?.code ?? null) === (refusal?.code ?? null) &&
        toast.window === window &&
        toast.text?.() === text?.(),
    );
    stopTimerOf(shown);
    const id = shown?.id ?? uniqueName();
    const wait = refusal?.waitSeconds ?? null;
    const timer = wait === null ? null : setTimeout(() => get().dismiss(id), wait * SECOND);
    const latest: ErrorToast = {
      id,
      kind: 'error',
      message,
      refusal,
      text,
      action,
      shownByTheForm,
      timer,
      window,
    };
    set((state) => ({
      toasts: shown
        ? state.toasts.map((toast) => (toast.id === id ? latest : toast))
        : [...state.toasts, latest],
    }));
  },
  showDone: (says, window = null) => {
    const shown = get().toasts.find(
      (toast) => toast.kind === 'done' && toast.says === says && toast.window === window,
    );
    // The same text again keeps its one message and starts the count of its time again.
    stopTimerOf(shown);
    const id = shown?.id ?? uniqueName();
    const timer = isSeen(window) ? setTimeout(() => get().dismiss(id), DONE_SHOWN_MS) : null;
    set((state) => ({
      toasts: shown
        ? state.toasts.map((toast) => (toast.id === id ? { ...toast, timer } : toast))
        : [...state.toasts, { id, kind: 'done', says, timer, window }],
    }));
  },
  offered: null,
  offer: (message) => set({ offered: message && { ...message, id: uniqueName() } }),
  hide: (message) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.message !== message),
    })),
  leaveThePauseToTheForm: (action) =>
    get()
      .toasts.filter((toast) => toast.action === action && toast.timer !== null)
      .forEach((toast) => get().dismiss(toast.id)),
  leaveTheRefusalToTheForm: (form) =>
    get()
      .toasts.filter((toast) => toast.shownByTheForm === form)
      .forEach((toast) => get().dismiss(toast.id)),
  forgetTheRefusals: (action) =>
    get()
      .toasts.filter(
        (toast) => toast.action !== undefined && (action === undefined || toast.action === action),
      )
      .forEach((toast) => get().dismiss(toast.id)),
  dismiss: (id) => {
    stopTimerOf(get().toasts.find((toast) => toast.id === id));
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
  clear: () => {
    get().toasts.forEach(stopTimerOf);
    set({ toasts: [], offered: null });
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
