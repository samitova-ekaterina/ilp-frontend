import { create } from 'zustand';
import { currentSession } from './request';

// An action that the user may ask for only once at a time, wherever its button stands and whichever page is open.
export type OnceAtATime =
  | 'confirmation-letter'
  | 'leaving-a-group'
  | 'name'
  | 'time-zone'
  | 'language'
  | 'email'
  | 'password'
  | 'statistics-consent'
  | 'teaching'
  | 'learning'
  | 'sign-out'
  | 'sign-in'
  | 'registration'
  | 'password-reset-letter';

type OnItsWay = {
  // The session it was asked in: an action of the user before does not hold the user there is now.
  session: symbol;
  // A mark of its own for each asking: an action asked again after it was taken back has another one.
  number: symbol;
  // Gone to the server: from then on it can no longer be taken back.
  sent: boolean;
  // What was chosen, shown by every place of the choice until the answer comes.
  value: unknown;
};

const asked = create<Partial<Record<OnceAtATime, OnItsWay>>>(() => ({}));

function ofThisSession(action: OnceAtATime): OnItsWay | undefined {
  const way = asked.getState()[action];
  return way?.session === currentSession() ? way : undefined;
}

export function useOnItsWay(action: OnceAtATime): boolean {
  return asked((state) => state[action]?.session === currentSession());
}

// The choice on its way, or nothing: a switch shows it, not the saved choice, until the answer comes.
export function useChoiceOnItsWay(action: OnceAtATime): { value: unknown } | null {
  const way = asked((state) => state[action]);
  return way?.session === currentSession() ? { value: way.value } : null;
}

export function useSentAlready(action: OnceAtATime): boolean {
  return asked((state) => state[action]?.session === currentSession() && state[action].sent);
}

// Taken at the press itself, before any drawing: a second press of a double click finds the action on its way.
export function askOnce(action: OnceAtATime, value?: unknown): boolean {
  if (ofThisSession(action) !== undefined) {
    return false;
  }
  put(action, value);
  return true;
}

function put(action: OnceAtATime, value: unknown): symbol {
  const number = Symbol(action);
  asked.setState({ [action]: { session: currentSession(), number, sent: false, value } });
  return number;
}

// The number of the action just asked for, which its request carries; an action asked without a press gets one now.
export function numberOf(action: OnceAtATime): symbol {
  return ofThisSession(action)?.number ?? put(action, undefined);
}

// An action taken back before it went is not sent at all: its number is no longer on its way.
export class ActionTakenBack extends Error {
  constructor() {
    super('The action was taken back before it was sent.');
    this.name = 'ActionTakenBack';
  }
}

export function isActionTakenBack(error: unknown): error is ActionTakenBack {
  return error instanceof ActionTakenBack;
}

// Called right before the request goes: an action taken back meanwhile stops here.
export function goingOut(action: OnceAtATime, number: symbol): void {
  const way = asked.getState()[action];
  if (way?.number !== number) {
    throw new ActionTakenBack();
  }
  asked.setState({ [action]: { ...way, sent: true } });
}

// Cancel or leaving the page: an action not sent yet is taken back, one sent already waits for its answer.
export function takeBack(action: OnceAtATime): void {
  const way = ofThisSession(action);
  if (way !== undefined && !way.sent) {
    asked.setState({ [action]: undefined });
  }
}

export function answered(action: OnceAtATime, number: symbol): void {
  if (asked.getState()[action]?.number === number) {
    asked.setState({ [action]: undefined });
  }
}

export function forgetWhatIsOnItsWay(): void {
  asked.setState({}, true);
}
