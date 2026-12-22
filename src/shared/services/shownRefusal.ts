import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { ActionKey } from './actions';
import type { Refusal } from './refusals';
import { currentSession } from './request';

const SECOND = 1000;

// Since: the moment of the answer, so that a form opened earlier does not count from its own older moment.
type Pause = { refusal: Refusal; since: number; until: number; session: symbol };

// A pause of the server belongs to the action and the user, not to the form: the form opened again still waits,
// and so does the form of another link of the same kind.
const pauses = create<Record<string, Pause | undefined>>(() => ({}));

function nameOf(action: ActionKey): string {
  return action.split(':')[0];
}

function secondsLeft(until: number, now: number): number {
  return Math.ceil((until - now) / SECOND);
}

// A pause the server has asked for, kept also when its form is no longer open to show it.
export function rememberThePause(action: ActionKey, refusal: Refusal): void {
  if (refusal.waitSeconds !== null) {
    const since = Date.now();
    pauses.setState({
      [nameOf(action)]: {
        refusal,
        since,
        until: since + refusal.waitSeconds * SECOND,
        session: currentSession(),
      },
    });
  }
}

export function forgetThePauses(): void {
  pauses.setState({}, true);
}

// A refusal of a form stays until the next try; a pause is counted from the answer and ends by itself.
export function useShownRefusal(action: ActionKey) {
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The time of the last count, so that the shown number follows the clock.
  const [counted, setNow] = useState(() => Date.now());
  const kept = pauses((state) => state[nameOf(action)]);
  const now = Math.max(counted, kept?.since ?? counted);
  const pause =
    kept?.session === currentSession() && secondsLeft(kept.until, now) > 0 ? kept : undefined;
  const until = pause?.until ?? null;

  useEffect(() => {
    if (until === null) {
      return undefined;
    }
    // At the end the pause is no longer taken: the count stops, and the next pause replaces it.
    const timer = window.setInterval(() => setNow(Date.now()), SECOND);
    return () => window.clearInterval(timer);
  }, [until]);

  return {
    refusal:
      pause === undefined
        ? refusal
        : { ...pause.refusal, waitSeconds: Math.max(1, secondsLeft(pause.until, now)) },
    waiting: pause !== undefined,
    show: (shown: Refusal) => {
      const wait = shown.waitSeconds;
      if (wait === null) {
        setRefusal(shown);
        return;
      }
      setRefusal(null);
      rememberThePause(action, shown);
    },
    clear: () => setRefusal(null),
  };
}

// A refusal that ends by itself: once the pause is over it is no reason any more.
export function isAPause(refusal: Refusal | null): boolean {
  return refusal !== null && refusal.waitSeconds !== null;
}
