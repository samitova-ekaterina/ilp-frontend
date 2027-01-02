import { type RefObject, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FlaggedPlace } from '../../../shared/models/api';
import { isOnTheWayToAnotherPage } from '../../../shared/services/owner';
import { firstToOpen, nextToCheck } from './placeChoice';

const PLACE = 'place';
const NO_PLACES: readonly FlaggedPlace[] = [];

type OpenPlace = {
  open: FlaggedPlace | undefined;
  go: (to: FlaggedPlace) => void;
  // The name of the open place, where the user goes on from after another one has opened.
  heading: RefObject<HTMLHeadingElement | null>;
};

// The open place stands in the address, so it is the same after a reload and after the sign-in; the history keeps only
// the page. A place that has gone with its exercise gives way to the next one to check.
export function useOpenPlace(places: readonly FlaggedPlace[] = NO_PLACES): OpenPlace {
  const [parameters, setParameters] = useSearchParams();
  const asked = parameters.get(PLACE);
  // The places among which the one of the address was last seen.
  const [seen, setSeen] = useState(places);
  const found = places.find(({ id }) => id === asked);
  if (found !== undefined && seen !== places) {
    setSeen(places);
  }
  const open = found ?? nextToCheck(seen, places, String(asked)) ?? firstToOpen(places);

  // A change of the address takes back the way to another page: the user has chosen that one already.
  const show = (id: string) => {
    if (!isOnTheWayToAnotherPage()) {
      setParameters({ [PLACE]: id }, { replace: true });
    }
  };
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOn = useRef<string>(undefined);
  const id = open?.id;
  useEffect(() => {
    if (id !== undefined && id !== asked) {
      show(id);
    }
    if (id !== undefined && id === focusOn.current) {
      focusOn.current = undefined;
      window.scrollTo(0, 0);
      heading.current!.focus({ preventScroll: true });
    }
  });
  const go = (to: FlaggedPlace) => {
    focusOn.current = to.id;
    show(to.id);
  };
  return { open, go, heading };
}
