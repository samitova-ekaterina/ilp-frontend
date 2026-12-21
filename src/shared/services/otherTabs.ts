// The tabs of one browser share the cookie of the session, so a sign-in or a sign-out in one changes the user of all.
export const USER_CHANNEL = 'ilp.user';
// The message names nothing of the user: a tab that gets it asks the server itself who is signed in now.
export const USER_CHANGED = 'user-changed';
// A browser without the channel tells the other tabs through its storage: a new value of the key reaches each of them.
export const USER_CHANGED_KEY = 'ilp.user-changed';

type Way = {
  // The storage may fill up or close at any time after the tab has opened, so a message through it may never come.
  sure: boolean;
  post: () => void;
  listen: (heard: () => void) => () => void;
};

function theChannel(): Way {
  const channel = new BroadcastChannel(USER_CHANNEL);
  return {
    sure: true,
    post: () => channel.postMessage(USER_CHANGED),
    listen: (heard) => {
      const onMessage = (event: MessageEvent) => {
        if (event.data === USER_CHANGED) {
          heard();
        }
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
  };
}

// A private window may refuse the storage: then nothing is told or heard through it, and each change is checked.
function theStorage(): Way {
  return {
    sure: false,
    post: () => {
      try {
        localStorage.setItem(USER_CHANGED_KEY, crypto.randomUUID());
      } catch {
        // Nothing to do: a tab that hears only through the storage checks the user itself before each change.
      }
    },
    listen: (heard) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === USER_CHANGED_KEY) {
          heard();
        }
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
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
  theWay().post();
}

const inThisTab = new Set<() => void>();

export function listenToTheOtherTabs(onChange: () => void): () => void {
  inThisTab.add(onChange);
  const stop = theWay().listen(onChange);
  return () => {
    inThisTab.delete(onChange);
    stop();
  };
}

// The tab has found the change itself, before any message: it acts as on a message of another tab.
export function actOnAChangeOfTheUser(): void {
  inThisTab.forEach((onChange) => onChange());
}
