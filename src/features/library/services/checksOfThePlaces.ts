import { useQueryClient } from '@tanstack/react-query';
import { type MouseEvent, useEffect, useEffectEvent, useRef } from 'react';
import type { FlaggedPlace, FlaggedPlacesResponse } from '../../../shared/models/api';
import { goesOnWith, lastPress } from '../../../shared/services/lastPress';
import { isApiError, NETWORK_FAILURE, SERVER_ERROR } from '../../../shared/services/request';
import { useToasts } from '../../../shared/services/toasts';
import type { useOpenPlace } from './openPlace';
import { placesReadLast, placesReadSinceTheChange } from './parsedMaterial';
import { askForACheck, CHECK_ACTIONS, useCheck } from './parsingCheck';
import { nextToCheck } from './placeChoice';

const EXCLUDED = 'library:places.excluded';

// Done by the server or not: no answer tells it.
const isOfAnUnknownOutcome = (error: unknown) =>
  isApiError(error) && (error.status === NETWORK_FAILURE || error.status >= SERVER_ERROR);

// What the author does here, and what the page does after it. An answer that comes after the page was left moves nothing.
export function useChecksOf(
  materialId: string,
  data: FlaggedPlacesResponse | undefined,
  { open, go }: ReturnType<typeof useOpenPlace>,
) {
  const client = useQueryClient();
  const confirmation = useCheck('place-confirmation');
  const exclusion = useCheck('exercise-exclusion');
  const giveBack = useCheck('exercise-return');
  const offer = useToasts((state) => state.offer);
  // The message is about this page and goes with it.
  useEffect(() => () => offer(null), [offer]);
  // The place the user is at, also while nothing of the places can be shown.
  const shown = useRef<string>(undefined);
  useEffect(() => {
    shown.current = open?.id ?? shown.current;
  });
  const offeredToReturn = useRef<FlaggedPlace>(undefined);
  const offerToReturn = (place: FlaggedPlace) => {
    offeredToReturn.current = place;
    offer({
      says: EXCLUDED,
      offers: {
        label: 'library:places.return',
        waitsFor: CHECK_ACTIONS,
        onAct: () => {
          const from = shown.current;
          if (askForACheck('exercise-return')) {
            giveBack.mutate(place.exercise.id, {
              onSuccess: () => {
                offer(null);
                if (shown.current === from) {
                  go(place);
                }
              },
            });
          }
        },
      },
    });
  };

  // What only the places read after an action tell: whether the checked one was the last, and whether an exercise is
  // excluded or returned when no answer has come. That reading may fail too, so each new one is looked at.
  const isToBeSaid = useRef(false);
  const perhapsExcluded = useRef<FlaggedPlace>(undefined);
  const lookAtThePlaces = () => {
    const read = placesReadSinceTheChange(client, materialId);
    if (read === undefined) {
      return;
    }
    if (isToBeSaid.current && read.pendingFlagCount === 0) {
      useToasts.getState().showDone('library:places.allChecked');
    }
    isToBeSaid.current = false;
    const isThere = ({ exercise }: FlaggedPlace) =>
      read.places.some((place) => place.exercise.id === exercise.id);
    if (perhapsExcluded.current && !isThere(perhapsExcluded.current)) {
      offerToReturn(perhapsExcluded.current);
      perhapsExcluded.current = undefined;
    }
    if (offeredToReturn.current && isThere(offeredToReturn.current)) {
      offeredToReturn.current = undefined;
      if (useToasts.getState().offered?.says === EXCLUDED) {
        offer(null);
      }
    }
  };
  const checkedOne = () => {
    isToBeSaid.current = true;
    lookAtThePlaces();
  };
  const onEachReading = useEffectEvent(lookAtThePlaces);
  useEffect(() => onEachReading(), [data]);

  // What was told of one place is no news at another one.
  const { id: at } = open ?? {};
  const toldAt = useRef(at);
  useEffect(() => {
    if (toldAt.current !== at) {
      toldAt.current = at;
      useToasts.getState().forgetTheRefusals('place-confirmation');
    }
  }, [at]);

  // The second press of a double one falls on the next place, which has opened meanwhile and was not read yet.
  const pressedLast = useRef<ReturnType<typeof lastPress>>(null);
  const isOfTheSamePress = (press: MouseEvent) => {
    const goesOn = goesOnWith(pressedLast.current, press.nativeEvent);
    pressedLast.current = lastPress();
    return goesOn;
  };

  return {
    confirm: (place: FlaggedPlace, press: MouseEvent) => {
      if (isOfTheSamePress(press) || !askForACheck('place-confirmation')) {
        return;
      }
      confirmation.mutate(place.id, {
        onSuccess: () => {
          const { places = [] } = placesReadLast(client, materialId) ?? {};
          const next = nextToCheck(places, places, place.id);
          // The user may have gone to another place by now.
          if (next !== undefined && shown.current === place.id) {
            go(next);
          }
          checkedOne();
        },
        onError: (error) => {
          // It would stand over another place, which is not checked.
          const isClosed = isApiError(error) && error.problem?.code === 'flag.closed';
          if (isClosed && shown.current !== place.id) {
            useToasts.getState().forgetTheRefusals('place-confirmation');
          }
        },
      });
    },
    exclude: (place: FlaggedPlace, press: MouseEvent) => {
      if (isOfTheSamePress(press) || !askForACheck('exercise-exclusion')) {
        return;
      }
      exclusion.mutate(place.exercise.id, {
        onSuccess: () => {
          perhapsExcluded.current = undefined;
          offerToReturn(place);
        },
        onError: (error) => {
          if (isOfAnUnknownOutcome(error)) {
            perhapsExcluded.current = place;
          }
        },
      });
    },
  };
}
