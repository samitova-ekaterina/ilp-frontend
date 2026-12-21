import type { MutationFunctionContext } from '@tanstack/react-query';
import { create } from 'zustand';
import { ownerOf } from './owner';
import { currentSession } from './request';

// An action that the user may ask for only once at a time, wherever its button stands.
export type OnceAtATime = 'confirmation-letter' | 'leaving-a-group';

// The session each action was asked in: an action of the user before does not hold the user there is now.
const asked = create<Partial<Record<OnceAtATime, symbol>>>(() => ({}));

export function useOnItsWay(action: OnceAtATime): boolean {
  return asked((state) => state[action]) === currentSession();
}

// Taken at the press itself, before any drawing: a second press of a double click finds the action on its way.
export function askOnce(action: OnceAtATime): boolean {
  if (asked.getState()[action] === currentSession()) {
    return false;
  }
  asked.setState({ [action]: currentSession() });
  return true;
}

export function answered(action: OnceAtATime, context: MutationFunctionContext): void {
  if (asked.getState()[action] === ownerOf(context)) {
    asked.setState({ [action]: undefined });
  }
}

export function forgetWhatIsOnItsWay(): void {
  asked.setState({}, true);
}
