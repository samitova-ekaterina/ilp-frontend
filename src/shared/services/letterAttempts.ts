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
    },
  });
  return counter;
}

export function endTheAttempt(action: LetterAction, number: number): void {
  const last = attempts.getState()[action];
  if (last?.number === number) {
    attempts.setState({ [action]: { ...last, state: 'done' } });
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

export type ShownAttempt = Pick<Attempt, 'state' | 'failure'> & { sameSession: boolean };

// The last attempt as the page without a link shows it: in the same entry of the history or in the same session.
export function useLastAttempt(action: LetterAction, place: string): ShownAttempt | null {
  const last = attempts((state) => state[action]);
  if (last === undefined) {
    return null;
  }
  const sameSession = last.session === currentSession();
  if (last.place !== place && !sameSession) {
    return null;
  }
  return { state: last.state, failure: last.failure, sameSession };
}

export function forgetTheAttempts(): void {
  attempts.setState({}, true);
}
