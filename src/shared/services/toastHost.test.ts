import { type MutationFunctionContext, QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import {
  closeTheWindow,
  openTheWindow,
  rememberTheWindowOf,
  useToastHost,
  windowOf,
} from './toastHost';

it('gives the messages back to the window below when the upper one closes', () => {
  const lower = document.createElement('dialog');
  const upper = document.createElement('dialog');
  const below = openTheWindow(lower);
  const above = openTheWindow(upper);
  expect(useToastHost.getState()).toEqual({ host: upper, opening: above });

  closeTheWindow(above);

  expect(useToastHost.getState()).toEqual({ host: lower, opening: below });
  closeTheWindow(below);
  expect(useToastHost.getState()).toEqual({ host: null, opening: null });
});

it('keeps the upper window when a window below it closes first', () => {
  const lower = document.createElement('dialog');
  const upper = document.createElement('dialog');
  const below = openTheWindow(lower);
  const above = openTheWindow(upper);

  closeTheWindow(below);

  expect(useToastHost.getState()).toEqual({ host: upper, opening: above });
  closeTheWindow(above);
});

it('changes nothing when a window that is not open closes', () => {
  const only = openTheWindow(document.createElement('dialog'));
  const before = useToastHost.getState();

  closeTheWindow(Symbol('another'));

  expect(useToastHost.getState()).toBe(before);
  closeTheWindow(only);
});

it('names no window for an action it was not told of', () => {
  const unknown = {
    client: new QueryClient(),
    meta: undefined,
  } as unknown as MutationFunctionContext;

  expect(windowOf(unknown)).toBeNull();
});

it('names the window that was open when the action started', () => {
  const context = {
    client: new QueryClient(),
    meta: undefined,
  } as unknown as MutationFunctionContext;
  const opening = openTheWindow(document.createElement('dialog'));

  rememberTheWindowOf(context);
  closeTheWindow(opening);

  expect(windowOf(context)).toBe(opening);
});
