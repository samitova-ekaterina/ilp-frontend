import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { type LetterAction, linkOnItsWay } from './actions';
import { CONTENT_ID, isThePage } from './thePage';
import { uniqueName } from './uniqueName';

// A link opened from a letter: its own name, and its value while the page that has received it is open.
export type LetterLink = { id: string | null; value: string | null };

// The page the link of each letter leads to.
let pages: [action: LetterAction, path: string][];

// The link whose page has not been drawn yet, or cannot be: its value waits here and nowhere else.
let arrived: LetterLink | null = null;

// The link of the page open now.
let open: LetterLink | null = null;

function idIn(state: unknown): string | null {
  const id = (state as { letterLink?: unknown } | null)?.letterLink;
  return typeof id === 'string' ? id : null;
}

// The value is taken out of the address before the router reads it, and before any text or code is asked for: it does
// not stay there when the page cannot be shown. The entry of the history gets only the name of its link.
function takeTheValueOut(): void {
  const { pathname, search, hash } = window.location;
  const letter = pages.find(([, path]) => isThePage(pathname, path));
  const value = hash.slice(1);
  if (letter === undefined || value === '' || value === CONTENT_ID) {
    return;
  }
  const known = [open, arrived].find((link) => link?.value === value);
  // The name stays in the browser longer than the page: after a reload a new link must not get the name of an earlier
  // one, so it is not a number of a counter. The same letter opened again while its page is open or its action is on
  // its way keeps the name: the action goes once, for both entries.
  const id = known?.id ?? linkOnItsWay(letter[0], value) ?? uniqueName();
  if (known === undefined) {
    arrived = { id, value };
  }
  // As the router writes an entry: its own state under usr, and no place in the order where it has not given one.
  window.history.replaceState(
    { idx: null, ...(window.history.state as object | null), usr: { letterLink: id } },
    '',
    pathname + search,
  );
}

// Called once, before the router is made: a letter opened in the same tab is then met here before the router too.
export function takeTheLinksOfTheLetters(leadingTo: typeof pages): void {
  pages = leadingTo;
  takeTheValueOut();
  window.addEventListener('popstate', takeTheValueOut);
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
  link: string,
): boolean {
  return !isAPlace(hash, state) && idIn(state) !== link;
}

// The open page takes the value over and is the only one to keep it: in another entry of the history, and on the page
// opened anew, the value and all that was typed for it are gone, its result stays.
export function useLetterLink(): LetterLink {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const named = idIn(state);
  const [shown, setShown] = useState<LetterLink | null>(null);
  // "Skip to content" may be pressed before the page is drawn: the place then belongs to the link that waits for it.
  const waits = named === null ? isAPlace(hash, state) : named === arrived?.id;
  let link = shown;
  if (arrived !== null && waits) {
    link = arrived;
  } else if (link === null || (!isAPlace(hash, state) && named !== link.id)) {
    link = { id: named, value: null };
  }
  if (link !== shown) {
    setShown(link);
  }
  useEffect(() => {
    open = link;
    if (arrived === link) {
      arrived = null;
    }
    return () => {
      open = null;
    };
  }, [link]);
  const { id } = link;
  useEffect(() => {
    if (named !== id) {
      void navigate({ pathname, search, hash }, { replace: true, state: { letterLink: id } });
    }
  }, [named, id, pathname, search, hash, navigate]);
  return link;
}
