import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTheWindow, openTheWindow } from './toastHost';
import { DONE_SHOWN_MS, useToasts } from './toasts';

function messages(): string[] {
  return useToasts
    .getState()
    .toasts.map((toast) => (toast.kind === 'error' ? toast.message : toast.says));
}

function refusals() {
  return useToasts
    .getState()
    .toasts.map((toast) => (toast.kind === 'error' ? toast.refusal : undefined));
}

it('shows a message', () => {
  const { show } = useToasts.getState();

  show('errors.server');

  expect(messages()).toEqual(['errors.server']);
});

it('shows the same message once, however many times it is asked for', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.network');

  expect(messages()).toEqual(['errors.network']);
});

it('shows different messages one after another', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.unexpected');

  expect(messages()).toEqual(['errors.network', 'errors.unexpected']);
});

it('hides a message by its text and leaves the others', () => {
  const { show, hide } = useToasts.getState();
  show('errors.network');
  show('errors.server');

  hide('errors.network');

  expect(messages()).toEqual(['errors.server']);
});

it('removes the message a user has closed and leaves the others', () => {
  const { show, dismiss } = useToasts.getState();
  show('errors.network');
  show('errors.server');
  const [first] = useToasts.getState().toasts;

  dismiss(first.id);

  expect(messages()).toEqual(['errors.server']);
});

it('gives every message its own identifier', () => {
  const { show } = useToasts.getState();

  show('errors.network');
  show('errors.server');

  const [first, second] = useToasts.getState().toasts;
  expect(first.id).not.toBe(second.id);
});

it('keeps the refusal of the server together with its spare message', () => {
  const { show } = useToasts.getState();
  const refusal = { code: 'auth.too-many-attempts', waitSeconds: 58 };

  show('errors.unexpected', refusal);

  expect(useToasts.getState().toasts).toMatchObject([{ message: 'errors.unexpected', refusal }]);
});

it('shows a refusal with the same reason once and refusals with different reasons one after another', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: 'auth.forbidden', waitSeconds: null });
  show('errors.unexpected', { code: 'auth.forbidden', waitSeconds: null });
  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 58 });
  show('errors.unexpected');

  const reasons = refusals().map((refusal) => refusal?.code);
  expect(reasons).toEqual(['auth.forbidden', 'auth.too-many-attempts', undefined]);
});

it('keeps one message of a repeated refusal and shows the time to wait of the latest answer', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 12 });
  show('errors.network');
  show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 90 });

  expect(refusals()).toEqual([{ code: 'auth.too-many-attempts', waitSeconds: 90 }, undefined]);
});

it('keeps one message of refusals without a reason and shows what the latest answer says', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', { code: null, waitSeconds: 90 });
  show('errors.unexpected');

  expect(refusals()).toEqual([undefined]);
});

it('leaves the messages about a done action when it hides an error by its text', () => {
  const { show, showDone, hide } = useToasts.getState();
  showDone('emailLine.sent');
  show('errors.network');

  hide('errors.network');

  expect(messages()).toEqual(['emailLine.sent']);
});

describe('a message about a done action', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the text it is given', () => {
    const { showDone } = useToasts.getState();

    showDone('emailLine.sent');

    expect(useToasts.getState().toasts).toMatchObject([{ kind: 'done', says: 'emailLine.sent' }]);
  });

  it('leaves by itself after five seconds', () => {
    const { showDone } = useToasts.getState();
    showDone('emailLine.sent');

    vi.advanceTimersByTime(DONE_SHOWN_MS - 1);
    const beforeTheTime = messages();
    vi.advanceTimersByTime(1);

    expect(DONE_SHOWN_MS).toBe(5000);
    expect(beforeTheTime).toEqual(['emailLine.sent']);
    expect(messages()).toEqual([]);
  });

  it('shown again with the same text stays one message and counts its five seconds again', () => {
    const { showDone } = useToasts.getState();
    showDone('emailLine.sent');
    vi.advanceTimersByTime(3000);

    showDone('emailLine.sent');
    const shownAgain = messages();
    vi.advanceTimersByTime(DONE_SHOWN_MS - 1);
    const beforeTheTime = messages();
    vi.advanceTimersByTime(1);

    expect(shownAgain).toEqual(['emailLine.sent']);
    expect(beforeTheTime).toEqual(['emailLine.sent']);
    expect(messages()).toEqual([]);
  });

  it('counts its time apart from a message with another text', () => {
    const { showDone } = useToasts.getState();
    showDone('emailLine.sent');
    vi.advanceTimersByTime(2000);
    showDone('profile:groups.left');

    vi.advanceTimersByTime(DONE_SHOWN_MS - 2000);

    expect(messages()).toEqual(['profile:groups.left']);
  });

  it('leaves the errors on the screen when it goes', () => {
    const { show, showDone } = useToasts.getState();
    show('errors.server');
    showDone('emailLine.sent');

    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(messages()).toEqual(['errors.server']);
  });

  it('keeps its count when the user closes an error', () => {
    const { show, showDone, dismiss } = useToasts.getState();
    showDone('emailLine.sent');
    show('errors.network');
    const [, error] = useToasts.getState().toasts;

    dismiss(error.id);
    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(messages()).toEqual([]);
  });

  it('removed before its time leaves no count behind', () => {
    const { showDone, dismiss } = useToasts.getState();
    showDone('emailLine.sent');
    const [message] = useToasts.getState().toasts;

    dismiss(message.id);

    expect(messages()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shown twice leaves no count behind when all messages are removed', () => {
    const { show, showDone, clear } = useToasts.getState();
    show('errors.network');
    showDone('emailLine.sent');
    showDone('profile:groups.left');
    showDone('emailLine.sent');

    clear();

    expect(messages()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it('keeps a message of one window apart from the same message of another window', () => {
  const window = Symbol('window');

  useToasts.getState().show('errors.network', undefined, window);
  useToasts.getState().show('errors.network');
  useToasts.getState().showDone('profile:saved.name', window);
  useToasts.getState().showDone('profile:saved.name');

  expect(useToasts.getState().toasts.map((toast) => toast.window)).toEqual([
    window,
    null,
    window,
    null,
  ]);
});

it('keeps one message when the same one comes again from the same window', () => {
  const window = Symbol('window');

  useToasts.getState().show('errors.network', undefined, window);
  useToasts.getState().show('errors.network', undefined, window);
  useToasts.getState().showDone('profile:saved.name', window);
  useToasts.getState().showDone('profile:saved.name', window);

  expect(useToasts.getState().toasts).toHaveLength(2);
});

describe('a message about a done action behind an open window', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts its five seconds from the moment the window closes', () => {
    const window = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:groups.left');

    vi.advanceTimersByTime(DONE_SHOWN_MS * 2);
    const behindTheWindow = messages();
    closeTheWindow(window);
    vi.advanceTimersByTime(DONE_SHOWN_MS - 1);
    const shownSince = messages();
    vi.advanceTimersByTime(1);

    expect(behindTheWindow).toEqual(['profile:groups.left']);
    expect(shownSince).toEqual(['profile:groups.left']);
    expect(messages()).toEqual([]);
  });

  it('of its own window counts at once', () => {
    const window = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:teach.done', window);

    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(messages()).toEqual([]);
    closeTheWindow(window);
  });

  it('of a lower window counts from when the window over it closes', () => {
    const lower = openTheWindow(document.createElement('dialog'));
    const upper = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('emailLine.sent', lower);
    useToasts.getState().show('errors.network');

    vi.advanceTimersByTime(DONE_SHOWN_MS);
    const underTheUpper = messages();
    closeTheWindow(upper);
    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(underTheUpper).toEqual(['emailLine.sent', 'errors.network']);
    expect(messages()).toEqual(['errors.network']);
    closeTheWindow(lower);
  });

  it('of a window closed already counts at once on the page', () => {
    const window = openTheWindow(document.createElement('dialog'));
    closeTheWindow(window);

    useToasts.getState().showDone('profile:groups.left', window);
    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(messages()).toEqual([]);
  });

  it('on the page waits while a second window opens over the first and closes', () => {
    const first = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:saved.name');
    closeTheWindow(openTheWindow(document.createElement('dialog')));

    vi.advanceTimersByTime(DONE_SHOWN_MS * 2);
    const behindTheWindow = messages();
    closeTheWindow(first);
    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(behindTheWindow).toEqual(['profile:saved.name']);
    expect(messages()).toEqual([]);
  });

  it('seen already keeps one count when a window opens and closes, and shown again counts anew', () => {
    useToasts.getState().showDone('profile:saved.name');
    vi.advanceTimersByTime(1000);
    closeTheWindow(openTheWindow(document.createElement('dialog')));
    vi.advanceTimersByTime(3000);

    useToasts.getState().showDone('profile:saved.name');
    vi.advanceTimersByTime(DONE_SHOWN_MS - 1);
    const beforeTheEnd = messages();
    vi.advanceTimersByTime(1);

    expect(beforeTheEnd).toEqual(['profile:saved.name']);
    expect(messages()).toEqual([]);
  });

  it('counted since its window closed counts anew when shown again', () => {
    const window = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:saved.name');
    closeTheWindow(window);
    vi.advanceTimersByTime(3000);

    useToasts.getState().showDone('profile:saved.name');
    vi.advanceTimersByTime(DONE_SHOWN_MS - 1);
    const beforeTheEnd = messages();
    vi.advanceTimersByTime(1);

    expect(beforeTheEnd).toEqual(['profile:saved.name']);
    expect(messages()).toEqual([]);
  });

  it('counted since its window closed keeps its own count when the user closes another message', () => {
    const window = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:teach.done', window);
    useToasts.getState().showDone('profile:saved.name');
    closeTheWindow(window);
    const [ofTheWindow] = useToasts.getState().toasts;

    useToasts.getState().dismiss(ofTheWindow.id);
    vi.advanceTimersByTime(DONE_SHOWN_MS);

    expect(messages()).toEqual([]);
  });

  it('leaves an error on the screen when a window opens and closes', () => {
    useToasts.getState().show('errors.network');

    closeTheWindow(openTheWindow(document.createElement('dialog')));
    vi.advanceTimersByTime(DONE_SHOWN_MS * 2);

    expect(messages()).toEqual(['errors.network']);
  });

  it('closed by the user before the window closes leaves no count behind', () => {
    const window = openTheWindow(document.createElement('dialog'));
    useToasts.getState().showDone('profile:saved.name');
    const [toast] = useToasts.getState().toasts;

    useToasts.getState().dismiss(toast.id);
    closeTheWindow(window);

    expect(messages()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a refusal with a pause', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('leaves by itself when the pause is over, and no earlier', () => {
    useToasts
      .getState()
      .show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 58 });

    vi.advanceTimersByTime(57_999);
    const beforeTheEnd = messages();
    vi.advanceTimersByTime(1);

    expect(beforeTheEnd).toEqual(['errors.unexpected']);
    expect(messages()).toEqual([]);
  });

  it('counts the pause of the latest answer when it comes again', () => {
    const { show } = useToasts.getState();
    show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 10 });
    vi.advanceTimersByTime(8_000);

    show('errors.unexpected', { code: 'auth.too-many-attempts', waitSeconds: 60 });
    vi.advanceTimersByTime(59_999);

    expect(messages()).toEqual(['errors.unexpected']);
    vi.advanceTimersByTime(1);
    expect(messages()).toEqual([]);
  });

  it('closed by the user before its end leaves no count behind', () => {
    useToasts.getState().show('errors.unexpected', { code: 'a.pause', waitSeconds: 10 });

    useToasts.getState().dismiss(useToasts.getState().toasts[0].id);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no count for a refusal without a pause', () => {
    useToasts.getState().show('errors.unexpected', { code: 'auth.forbidden', waitSeconds: null });

    expect(vi.getTimerCount()).toBe(0);
  });
});

it('keeps the same refusal of two forms as two messages', () => {
  const { show } = useToasts.getState();

  show('errors.unexpected', undefined, null, { text: () => 'Name: It did not work.', action: 'x' });
  show('errors.unexpected', undefined, null, {
    text: () => 'E-mail: It did not work.',
    action: 'x',
  });
  show('errors.unexpected', undefined, null, { text: () => 'Name: It did not work.', action: 'x' });

  expect(
    useToasts.getState().toasts.map((toast) => (toast.kind === 'error' ? toast.text?.() : null)),
  ).toEqual(['Name: It did not work.', 'E-mail: It did not work.']);
});

describe('what was told of an action', () => {
  const kept = () => useToasts.getState().toasts.map(({ message, action }) => action ?? message);

  beforeEach(() => {
    const { show, showDone } = useToasts.getState();
    show('errors.network');
    show('errors.server', undefined, null, { action: 'name' });
    show('errors.unexpected', undefined, null, { action: 'email' });
    showDone('profile:saved.name');
  });

  it('is forgotten for that action only', () => {
    useToasts.getState().forgetTheRefusals('name');

    expect(kept()).toEqual(['errors.network', 'email', undefined]);
  });

  it('is forgotten for every action, and a message of no action stays', () => {
    useToasts.getState().forgetTheRefusals();

    expect(kept()).toEqual(['errors.network', undefined]);
  });
});

it('leaves to the form only the pause of its own action', () => {
  const { show, leaveThePauseToTheForm } = useToasts.getState();
  const pause = { code: 'auth.too-many-attempts', waitSeconds: 60 };
  show('errors.unexpected', pause, null, { action: 'sign-in' });
  show('errors.server', undefined, null, { action: 'sign-in' });
  show('errors.network', pause, null, { action: 'name' });

  leaveThePauseToTheForm('sign-in');

  expect(useToasts.getState().toasts.map(({ message }) => message)).toEqual([
    'errors.server',
    'errors.network',
  ]);
});

it('leaves a refusal only to the form it was asked from', () => {
  const [mine, another] = [Symbol('mine'), Symbol('another')];
  const { show, leaveTheRefusalToTheForm } = useToasts.getState();
  show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: mine });
  show('errors.server', undefined, null, { action: 'name' });

  leaveTheRefusalToTheForm(another);
  expect(useToasts.getState().toasts).toHaveLength(2);
  leaveTheRefusalToTheForm(mine);

  expect(useToasts.getState().toasts.map(({ message }) => message)).toEqual(['errors.server']);
});
