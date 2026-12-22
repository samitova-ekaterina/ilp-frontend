import { uniqueName } from './uniqueName';

// The tabs of one browser share the cookie of the session, so a sign-in or a sign-out in one changes the user of all.
export const USER_CHANNEL = 'ilp.user';
// This message names nothing of the user: a tab that gets it asks the server itself who is signed in now.
export const USER_CHANGED = 'user-changed';
// A browser without the channel tells the other tabs through its storage: a new value of the key reaches each of them.
export const USER_CHANGED_KEY = 'ilp.user-changed';

// A correction of the own address in one tab, told to the others: with it they know the new address for the same user.
export type Correction = { address: string; state: 'sent' | 'accepted' | 'failed' };

type Way = {
  // The storage may fill up or close at any time after the tab has opened, so a message through it may never come.
  sure: boolean;
  tellTheChange: () => void;
  hearTheChange: (heard: () => void) => () => void;
  tellTheCorrection: (correction: Correction) => void;
  hearTheCorrection: (heard: (correction: Correction) => void) => () => void;
};

function isACorrection(message: unknown): message is Correction {
  return typeof message === 'object' && message !== null && 'address' in message;
}

function theChannel(): Way {
  const channel = new BroadcastChannel(USER_CHANNEL);
  const hear = (onMessage: (event: MessageEvent<unknown>) => void) => {
    channel.addEventListener('message', onMessage);
    return () => channel.removeEventListener('message', onMessage);
  };
  return {
    sure: true,
    tellTheChange: () => channel.postMessage(USER_CHANGED),
    hearTheChange: (heard) =>
      hear(({ data }) => {
        if (data === USER_CHANGED) {
          heard();
        }
      }),
    // The address lives only in the open tabs of the application: the channel keeps nothing.
    tellTheCorrection: (correction) => channel.postMessage(correction),
    hearTheCorrection: (heard) =>
      hear(({ data }) => {
        if (isACorrection(data)) {
          heard(data);
        }
      }),
  };
}

// A private window may refuse the storage: then nothing is told or heard through it, and each change is checked.
function theStorage(): Way {
  const tellTheChange = () => {
    try {
      localStorage.setItem(USER_CHANGED_KEY, uniqueName());
    } catch {
      // Nothing to do: a tab that hears only through the storage checks the user itself before each change.
    }
  };
  return {
    sure: false,
    tellTheChange,
    hearTheChange: (heard) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === USER_CHANGED_KEY) {
          heard();
        }
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
    // No address is written into the storage: the other tabs start anew with the corrected user,
    // and do not take someone who gets the earlier address later for the same user.
    tellTheCorrection: ({ state }) => {
      if (state === 'accepted') {
        tellTheChange();
      }
    },
    hearTheCorrection: () => () => {},
  };
}

let way: Way | undefined;

function theWay(): Way {
  if (way === undefined) {
    way = typeof BroadcastChannel === 'function' ? theChannel() : theStorage();
  }
  return way;
}

// Only the channel is sure to bring every message; otherwise an action checks the user itself before it is sent.
export function canHearTheOtherTabs(): boolean {
  return theWay().sure;
}

export function tellTheOtherTabs(): void {
  theWay().tellTheChange();
}

export function tellTheCorrection(correction: Correction): void {
  theWay().tellTheCorrection(correction);
}

export function listenToTheCorrections(heard: (correction: Correction) => void): () => void {
  return theWay().hearTheCorrection(heard);
}

const inThisTab = new Set<() => void>();

export function listenToTheOtherTabs(onChange: () => void): () => void {
  inThisTab.add(onChange);
  const stop = theWay().hearTheChange(onChange);
  return () => {
    inThisTab.delete(onChange);
    stop();
  };
}

// The tab has found the change itself, before any message: it acts as on a message of another tab.
export function actOnAChangeOfTheUser(): void {
  inThisTab.forEach((onChange) => onChange());
}
