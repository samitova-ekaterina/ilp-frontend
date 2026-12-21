import type { MutationFunctionContext } from '@tanstack/react-query';
import { create } from 'zustand';

// A window opened over the page shuts the page off: the messages of its own actions then stand inside it.
// Each opening is a window of its own, also when the same element asks about another subject.
type Opened = { host: HTMLElement; opening: symbol };

// A window may open over another one: when the upper one closes, the one below holds its messages again.
const opened: Opened[] = [];

export const useToastHost = create<{ host: HTMLElement | null; opening: symbol | null }>(() => ({
  host: null,
  opening: null,
}));

function showTheUpper(): void {
  const upper = opened.at(-1);
  useToastHost.setState({ host: upper?.host ?? null, opening: upper?.opening ?? null });
}

export function openTheWindow(host: HTMLElement): symbol {
  const opening = Symbol('window');
  opened.push({ host, opening });
  showTheUpper();
  return opening;
}

export function closeTheWindow(opening: symbol): void {
  const index = opened.findIndex((window) => window.opening === opening);
  if (index !== -1) {
    opened.splice(index, 1);
    showTheUpper();
  }
}

// The window that was open when an action started: a message of another action waits outside it.
const windows = new WeakMap<MutationFunctionContext, symbol | null>();

export function rememberTheWindowOf(context: MutationFunctionContext): void {
  windows.set(context, useToastHost.getState().opening);
}

export function windowOf(context: MutationFunctionContext): symbol | null {
  return windows.get(context) ?? null;
}
