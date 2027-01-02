import { create } from 'zustand';
import { currentSession, isAnswerOfAnEarlierSession } from './request';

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
  | 'password-reset-letter'
  | 'material-upload'
  | 'place-confirmation'
  | 'exercise-exclusion'
  | 'exercise-return';

export type LetterAction = 'email-confirmation' | 'password-reset';

// An action by a link of a letter belongs to the link, not to the user: each link has a record of its own.
type OfALink = `${LetterAction}:${string}`;

export type ActionKey = OnceAtATime | OfALink;

export function ofTheLink(action: LetterAction, link: string): ActionKey {
  return `${action}:${link}`;
}

// The one record of an action, from the press to its end: the forms, the switches, the windows and the pages
// of the links all read it, and nothing else keeps where the action is.
type Action = {
  // The session it was asked in: an action of the user before does not hold the user there is now.
  session: symbol;
  // A mark of its own for each asking: an action asked again after it was taken back has another one.
  number: symbol;
  // Waiting for the network or the token; sent, and from then on not taken back; done or refused, kept for a link only.
  step: 'waiting' | 'sent' | 'done' | 'failed';
  // Cancelled or left after it was sent: should the server refuse its token, it is not sent a second time.
  givenUp: boolean;
  // What was chosen, shown by every place of the choice until the answer comes.
  value: unknown;
  // The refusal of a link, told also on its page opened anew without the value.
  failure: unknown;
  // After a new password: whether "who am I" named a user, nobody, or failed and said nothing.
  signedIn: boolean | null;
};

const actions = create<Partial<Record<ActionKey, Action>>>(() => ({}));

// The name of the action without its link: a pause and a message are of the action, whichever letter it is asked by.
export function nameOf(key: ActionKey): string {
  return key.split(':')[0];
}

function isOfALink(key: ActionKey): key is OfALink {
  return key.includes(':');
}

function onItsWay(key: ActionKey, action: Action | undefined): action is Action {
  return (
    action !== undefined &&
    (action.step === 'waiting' || action.step === 'sent') &&
    (isOfALink(key) || action.session === currentSession())
  );
}

function change(key: ActionKey, changed: Partial<Action>): void {
  const action = actions.getState()[key];
  if (action !== undefined) {
    actions.setState({ [key]: { ...action, ...changed } });
  }
}

export function isOnItsWay(key: ActionKey): boolean {
  return onItsWay(key, actions.getState()[key]);
}

export function useOnItsWay(key: ActionKey): boolean {
  return actions((state) => onItsWay(key, state[key]));
}

// Actions that change the same thing go one at a time: none of them is asked for while another one is on its way.
export function isAnyOnItsWay(keys: readonly ActionKey[]): boolean {
  return keys.some(isOnItsWay);
}

export function useAnyOnItsWay(keys: readonly ActionKey[]): boolean {
  return actions((state) => keys.some((key) => onItsWay(key, state[key])));
}

// The choice on its way, or nothing: a switch shows it, not the saved choice, until the answer comes.
export function useChoiceOnItsWay(key: ActionKey): { value: unknown } | null {
  const action = actions((state) => state[key]);
  return onItsWay(key, action) ? { value: action.value } : null;
}

export function useSentAlready(key: ActionKey): boolean {
  return actions((state) => onItsWay(key, state[key]) && state[key].step === 'sent');
}

// Taken at the press itself, before any drawing: a second press of a double click finds the action on its way.
export function askOnce(key: ActionKey, value?: unknown): boolean {
  if (onItsWay(key, actions.getState()[key])) {
    return false;
  }
  put(key, value);
  return true;
}

// On its way or with a result, right now and not as the page was drawn.
export function isAskedFor(key: ActionKey): boolean {
  return actions.getState()[key] !== undefined;
}

function put(key: ActionKey, value: unknown): symbol {
  const number = Symbol(key);
  const action: Action = {
    session: currentSession(),
    number,
    step: 'waiting',
    givenUp: false,
    value,
    failure: null,
    signedIn: null,
  };
  actions.setState({ [key]: action });
  return number;
}

// The number of the action just asked for, which its request carries; an action asked without a press gets one now.
export function numberOf(key: ActionKey): symbol {
  const action = actions.getState()[key];
  return onItsWay(key, action) ? action.number : put(key, undefined);
}

// The session was opened by the action itself: until "who am I" is read, the action is still on its way in it.
export function carryIntoTheNewSession(key: ActionKey): void {
  change(key, { session: currentSession() });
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

export function isTakenBack(key: ActionKey, number: symbol): boolean {
  return actions.getState()[key]?.number !== number;
}

// Called right before the request goes: an action taken back meanwhile stops here.
export function goingOut(key: ActionKey, number: symbol): void {
  if (isTakenBack(key, number)) {
    throw new ActionTakenBack();
  }
  change(key, { step: 'sent' });
}

// The server has refused the token of the request and carried nothing out: the action waits again, for a new token.
export function backToWaiting(key: ActionKey, number: symbol): void {
  if (actions.getState()[key]?.givenUp) {
    holdBack(key, number);
  } else {
    changeTheSame(key, number, { step: 'waiting' });
  }
}

// Cancel or leaving the page: an action not sent yet is taken back, one sent already waits for its answer.
export function takeBack(key: ActionKey): boolean {
  const action = actions.getState()[key];
  if (!onItsWay(key, action)) {
    return false;
  }
  const waits = action.step === 'waiting';
  actions.setState({ [key]: waits ? undefined : { ...action, givenUp: true } });
  return waits;
}

// The server asks to wait: the action does not go out any more, and its page or form is as before the press.
export function holdBack(key: ActionKey, number: symbol): void {
  if (!isTakenBack(key, number)) {
    actions.setState({ [key]: undefined });
  }
}

// The name of the link of the same letter whose action is on its way: the value is kept only until the answer.
// An action of the user before that still waits will not be sent.
export function linkOnItsWay(action: LetterAction, value: string): string | null {
  const start = `${action}:`;
  const found = Object.entries(actions.getState()).find(
    ([key, asked]) =>
      key.startsWith(start) &&
      asked?.value === value &&
      (asked.step === 'sent' || asked.session === currentSession()),
  );
  return found === undefined ? null : found[0].slice(start.length);
}

// The answer has come. The result of a link has been written by then and stays for its page.
export function answered(key: ActionKey, number: symbol): void {
  if (!isOfALink(key) && actions.getState()[key]?.number === number) {
    actions.setState({ [key]: undefined });
  }
}

// The end of an asking taken back meanwhile says nothing of the one that has taken its place.
function changeTheSame(key: ActionKey, number: symbol, changed: Partial<Action>): void {
  if (!isTakenBack(key, number)) {
    change(key, changed);
  }
}

export function endTheLink(key: ActionKey, number: symbol, signedIn: boolean | null = null): void {
  changeTheSame(key, number, { step: 'done', value: undefined, signedIn });
}

// The check right after a new password has failed, and a later answer "who am I" has named the same user:
// whoever asked it, the page of the link says that the user is still signed in.
export function sayThatTheUserIsStillSignedIn(): void {
  Object.entries(actions.getState()).forEach(([key, action]) => {
    if (
      key.startsWith('password-reset:') &&
      action?.step === 'done' &&
      action.signedIn === null &&
      action.session === currentSession()
    ) {
      change(key as ActionKey, { signedIn: true });
    }
  });
}

// A refusal that came after a change of the user is kept as the server gave it: it is about the link.
export function failTheLink(key: ActionKey, number: symbol, failure: unknown): void {
  changeTheSame(key, number, {
    step: 'failed',
    value: undefined,
    failure: isAnswerOfAnEarlierSession(failure) ? failure.cause : failure,
  });
}

export type ResultOfALink = Pick<Action, 'step' | 'failure' | 'signedIn'> & {
  sameSession: boolean;
};

// What the page of a link shows for it, also when it is opened anew in the same entry of the history.
export function useResultOfTheLink(
  action: LetterAction,
  link: string | null,
): ResultOfALink | null {
  // A page without a link finds nothing: no link is named "null".
  const last = actions((state) => state[ofTheLink(action, String(link))]);
  return last === undefined
    ? null
    : {
        step: last.step,
        failure: last.failure,
        signedIn: last.signedIn,
        sameSession: last.session === currentSession(),
      };
}

export function forgetTheActions(): void {
  actions.setState({}, true);
}
