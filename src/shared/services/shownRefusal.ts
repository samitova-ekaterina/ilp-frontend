import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { type ActionKey, nameOf } from './actions';
import { openAddress } from './openAddress';
import type { Refusal } from './refusals';
import { currentSession } from './request';
import { isTheSameAddress } from './thePage';
import { useToasts } from './toasts';

const SECOND = 1000;

// Since: the moment of the answer, so that a form opened earlier does not count from its own older moment.
type Pause = { refusal: Refusal; since: number; until: number; session: symbol };

// A pause of the server belongs to the action and the user, not to the form: the form opened again still waits,
// and so does the form of another link of the same kind.
const pauses = create<Record<string, Pause | undefined>>(() => ({}));

// The forms on the screen now, by their actions, each with its address: each opening is a form of its own.
const openForms = new Map<string, Map<symbol, string | null>>();

// The form an action is asked from, or nothing for a switch, a row or a question window.
export function formOf(action: ActionKey): symbol | null {
  return [...(openForms.get(nameOf(action))?.keys() ?? [])].at(-1) ?? null;
}

// Where the form stands, also while the router is at the next page already.
export function addressOfTheForm(action: ActionKey, form: symbol): string | null {
  return openForms.get(nameOf(action))?.get(form) ?? null;
}

export function isFormOpen(action: ActionKey, form: symbol): boolean {
  return openForms.get(nameOf(action))?.has(form) ?? false;
}

// The user has given up the way to another page or come back from it before it was drawn: a form still on the
// screen at its own address shows its refusals itself.
export function letTheOpenFormsTell(): void {
  const open = openAddress() ?? '';
  for (const forms of openForms.values()) {
    for (const [form, address] of forms) {
      if (isTheSameAddress(open, address ?? '')) {
        useToasts.getState().leaveTheRefusalToTheForm(form);
      }
    }
  }
}

function useOpenForm(action: ActionKey): void {
  const name = nameOf(action);
  useEffect(() => {
    const form = Symbol(name);
    const forms = openForms.get(name) ?? new Map<symbol, string | null>();
    openForms.set(name, forms.set(form, openAddress()));
    useToasts.getState().leaveThePauseToTheForm(name);
    return () => {
      forms.delete(form);
    };
  }, [name]);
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

// Since when the server asks to wait before the next try, or nothing when it does not.
export function pausedSince(action: ActionKey): number | null {
  const kept = pauses.getState()[nameOf(action)];
  return kept?.session === currentSession() && kept.until > Date.now() ? kept.since : null;
}

export function forgetThePauses(): void {
  pauses.setState({}, true);
}

const lifted = new Map<string, number>();

// How many times the pause of the action has been lifted: a try sent before the last time must not bring it back.
export function timesLifted(action: ActionKey): number {
  return lifted.get(nameOf(action)) ?? 0;
}

// The server has lifted the pause, or may have: the next try asks the server itself.
export function forgetThePauseOf(action: ActionKey): void {
  lifted.set(nameOf(action), timesLifted(action) + 1);
  pauses.setState({ [nameOf(action)]: undefined });
  useToasts.getState().forgetTheRefusals(nameOf(action));
}

// A refusal of a form stays until the next try; a pause is counted from the answer and ends by itself.
export function useShownRefusal(action: ActionKey) {
  useOpenForm(action);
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
