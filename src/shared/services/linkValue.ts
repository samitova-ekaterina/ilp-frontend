import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { uniqueName } from './uniqueName';

// A link opened from a letter: its own name, and its value while the page that has received it is open.
export type LetterLink = { id: string | null; value: string | null };

type OnItsWay = (value: string) => string | null;

// What stands after # is the value of a link from a letter, unless it names a place on the page, as "Skip to content".
function valueIn(hash: string): string | null {
  const after = hash.slice(1);
  return after === '' || document.getElementById(after) !== null ? null : after;
}

// The name is written into the entry of the history, which stays in the browser longer than the page:
// after a reload a new link must not get the name of an earlier one, so it is not a number of a counter.
// The same letter opened again while its action is on its way keeps the name: the action goes once, for both entries.
function newLink(value: string, onItsWay?: OnItsWay): LetterLink {
  return { id: onItsWay?.(value) ?? uniqueName(), value };
}

function idIn(state: unknown): string | null {
  const id = (state as { letterLink?: unknown } | null)?.letterLink;
  return typeof id === 'string' ? id : null;
}

// A place on the page, just opened, has no name yet: it belongs to the link shown.
function isAPlace(hash: string, state: unknown): boolean {
  return hash !== '' && idIn(state) === null;
}

// Whether the entry of the history open now is the one of the link: its page may have been left or drawn anew.
export function isTheLinkOpen(link: string): boolean {
  // The router keeps the state of an entry under usr.
  return idIn((window.history.state as { usr?: unknown } | null)?.usr) === link;
}

// Whether the way leads away from the link: to another letter or to an entry of the history without this link.
export function leadsToAnotherLink(
  { hash, state }: { hash: string; state: unknown },
  { id, value }: { id: string; value: string },
): boolean {
  const arrived = valueIn(hash);
  if (arrived !== null) {
    return arrived !== value;
  }
  return !isAPlace(hash, state) && idIn(state) !== id;
}

// The value is taken out of the address at once and is not written anywhere: the entry of the history gets only
// the name of its link. In another entry the value and all that was typed for it are gone, its result stays.
export function useLetterLink(onItsWay?: OnItsWay): LetterLink {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const arrived = valueIn(hash);
  const named = idIn(state);
  const [shown, setShown] = useState<LetterLink | null>(null);
  let link = shown;
  if (arrived !== null) {
    link = arrived === shown?.value ? shown : newLink(arrived, onItsWay);
  } else if (link === null || (!isAPlace(hash, state) && named !== link.id)) {
    link = { id: named, value: null };
  }
  if (link !== shown) {
    setShown(link);
  }
  const { id } = link;
  useEffect(() => {
    if (named !== id) {
      const place = arrived === null ? hash : '';
      void navigate(
        { pathname, search, hash: place },
        { replace: true, state: { letterLink: id } },
      );
    }
  }, [arrived, named, id, pathname, search, hash, navigate]);
  return link;
}
