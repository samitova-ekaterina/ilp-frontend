import { create } from 'zustand';
import { currentSession, isAnswerOfAnEarlierSession } from './request';

export type LetterAction = 'email-confirmation' | 'password-reset';

type Attempt = {
  number: number;
  // The entry of the history the link was opened in: the page opened anew in it still shows the result.
  place: string | null;
  session: symbol;
  state: 'pending' | 'done' | 'failed';
  // The refusal of the link, told also on the page opened anew without it.
  failure: unknown;
  // After a new password: whether "who am I" named a user, nobody, or failed and said nothing.
  signedIn: boolean | null;
};

// The last attempt of each link of a letter in this tab, kept apart from what is forgotten at a change of the user.
const attempts = create<Partial<Record<LetterAction, Attempt>>>(() => ({}));
let counter = 0;

function placeNow(): string | null {
  const state: unknown = window.history.state;
  const key = (state as { key?: unknown } | null)?.key;
  return typeof key === 'string' ? key : null;
}

// A new link replaces the attempt before it: a late answer of an earlier link changes nothing any more.
export function startAnAttempt(action: LetterAction): number {
  counter += 1;
  attempts.setState({
    [action]: {
      number: counter,
      place: placeNow(),
      session: currentSession(),
      state: 'pending',
      failure: null,
      signedIn: null,
    },
  });
  return counter;
}

export function endTheAttempt(
  action: LetterAction,
  number: number,
  signedIn: boolean | null = null,
): void {
  const last = attempts.getState()[action];
  if (last?.number === number) {
    attempts.setState({ [action]: { ...last, state: 'done', signedIn } });
  }
}

export function failTheAttempt(action: LetterAction, number: number, failure: unknown): void {
  const last = attempts.getState()[action];
  if (last?.number === number) {
    attempts.setState({
      [action]: {
        ...last,
        state: 'failed',
        // A refusal that came after a change of the user is kept as the server gave it: it is about the link.
        failure: isAnswerOfAnEarlierSession(failure) ? failure.cause : failure,
      },
    });
  }
}

export type ShownAttempt = Pick<Attempt, 'state' | 'failure' | 'signedIn'> & {
  sameSession: boolean;
};

// The last attempt as the page without a link shows it, only in the entry of the history the link was opened in:
// another entry, as one of an earlier link, has no result of its own any more.
export function useLastAttempt(action: LetterAction, place: string): ShownAttempt | null {
  const last = attempts((state) => state[action]);
  if (last?.place !== place) {
    return null;
  }
  return {
    state: last.state,
    failure: last.failure,
    signedIn: last.signedIn,
    sameSession: last.session === currentSession(),
  };
}

export function forgetTheAttempts(): void {
  attempts.setState({}, true);
}
