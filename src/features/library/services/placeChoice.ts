import type { FlaggedPlace } from '../../../shared/models/api';

// A place of an exercise without a type waits for nothing: the exercise can only be excluded.
const isToCheck = ({ checked, exercise }: FlaggedPlace) => !checked && exercise.hasType;

export type StateOfAPlace = 'checked' | 'notChecked' | 'notParsed';

export function stateOf({ checked, exercise }: FlaggedPlace): StateOfAPlace {
  if (!exercise.hasType) {
    return 'notParsed';
  }
  return checked ? 'checked' : 'notChecked';
}

export function firstToOpen(places: readonly FlaggedPlace[]): FlaggedPlace | undefined {
  return places.find(isToCheck) ?? places[0];
}

// The next place to check after this one, in a circle. The order is the one in which the place was last seen: it may be
// gone by now with its whole exercise, and what is to be checked is told by the places there are now.
export function nextToCheck(
  order: readonly FlaggedPlace[],
  places: readonly FlaggedPlace[],
  id: string,
): FlaggedPlace | undefined {
  const at = order.findIndex((place) => place.id === id);
  const now = new Map(places.map((place) => [place.id, place]));
  return [...order.slice(at + 1), ...order.slice(0, at)]
    .map((place) => now.get(place.id))
    .find((place) => place !== undefined && isToCheck(place));
}

// Without an answer there is nothing to confirm: the button stays and says what to do first.
export function confirmationOf({
  checked,
  actions,
}: FlaggedPlace): 'possible' | 'noAnswer' | 'none' {
  if (actions.includes('confirm')) {
    return 'possible';
  }
  return !checked && actions.includes('correct') ? 'noAnswer' : 'none';
}
