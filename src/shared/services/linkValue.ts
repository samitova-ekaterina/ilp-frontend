import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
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

// The name of the entry of the history open now, as it was before the next one is opened.
let here: string | null = null;

function idIn(state: unknown): string | null {
  const id = (state as { letterLink?: unknown } | null)?.letterLink;
  return typeof id === 'string' ? id : null;
}

// The router keeps the state of an entry under usr.
function nameOfTheEntry(): string | null {
  return idIn((window.history.state as { usr?: unknown } | null)?.usr);
}

// As the router writes an entry: its own state under usr, and no place in the order where it has not given one.
function nameTheEntry(id: string, hash: string): void {
  window.history.replaceState(
    { idx: null, ...(window.history.state as object | null), usr: { letterLink: id } },
    '',
    window.location.pathname + window.location.search + hash,
  );
}

// The value is taken out of the address before the router reads it, and before any text or code is asked for: it does
// not stay there when the page cannot be shown. The entry of the history gets only the name of its link.
function takeTheValueOut(): void {
  const { pathname, hash } = window.location;
  const letter = pages.find(([, path]) => isThePage(pathname, path));
  const value = hash.slice(1);
  if (letter === undefined || value === '') {
    return;
  }
  if (value === CONTENT_ID) {
    // "Skip to content" opens an entry of its own: it belongs to the link of the entry it was pressed in.
    if (here !== null && nameOfTheEntry() === null) {
      nameTheEntry(here, hash);
    }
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
  nameTheEntry(id, '');
}

function meetTheEntry(): void {
  takeTheValueOut();
  here = nameOfTheEntry();
}

// Called once, before the router is made: a letter opened in the same tab is then met here before the router too.
export function takeTheLinksOfTheLetters(leadingTo: typeof pages): void {
  pages = leadingTo;
  meetTheEntry();
  window.addEventListener('popstate', meetTheEntry);
}

// Whether the entry of the history open now is the one of the link: its page may have been left or drawn anew.
export function isTheLinkOpen(link: string): boolean {
  return nameOfTheEntry() === link;
}

// Whether the way leads away from the link: to another letter or to an entry of the history without this link.
export function leadsToAnotherLink({ state }: { state: unknown }, link: string): boolean {
  return idIn(state) !== link;
}

// The open page takes the value over and is the only one to keep it: in another entry of the history, and on the page
// opened anew, the value and all that was typed for it are gone, its result stays.
export function useLetterLink(): LetterLink {
  const named = idIn(useLocation().state);
  const [shown, setShown] = useState<LetterLink | null>(null);
  let link = shown;
  if (arrived !== null && arrived.id === named) {
    link = arrived;
  } else if (link === null || link.id !== named) {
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
  return link;
}
