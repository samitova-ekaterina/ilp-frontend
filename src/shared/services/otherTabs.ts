// The tabs of one browser share the cookie of the session, so a sign-in or a sign-out in one changes the user of all.
export const USER_CHANNEL = 'ilp.user';
// The message names nothing of the user: a tab that gets it asks the server itself who is signed in now.
export const USER_CHANGED = 'user-changed';
// A browser without the channel tells the other tabs through its storage: a new value of the key reaches each of them.
export const USER_CHANGED_KEY = 'ilp.user-changed';

// The own address corrected in one tab: the other tabs take the next answer with a new address for the same user.
export const ADDRESS_CORRECTED = 'address-corrected';
export const ADDRESS_CORRECTED_KEY = 'ilp.address-corrected';

type Message = typeof USER_CHANGED | typeof ADDRESS_CORRECTED;

const KEYS: Record<Message, string> = {
  [USER_CHANGED]: USER_CHANGED_KEY,
  [ADDRESS_CORRECTED]: ADDRESS_CORRECTED_KEY,
};

type Way = {
  // The storage may fill up or close at any time after the tab has opened, so a message through it may never come.
  sure: boolean;
  post: (message: Message) => void;
  listen: (message: Message, heard: () => void) => () => void;
};

function theChannel(): Way {
  const channel = new BroadcastChannel(USER_CHANNEL);
  return {
    sure: true,
    post: (message) => channel.postMessage(message),
    listen: (message, heard) => {
      const onMessage = (event: MessageEvent) => {
        if (event.data === message) {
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
    post: (message) => {
      try {
        localStorage.setItem(KEYS[message], crypto.randomUUID());
      } catch {
        // Nothing to do: a tab that hears only through the storage checks the user itself before each change.
      }
    },
    listen: (message, heard) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === KEYS[message]) {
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
  theWay().post(USER_CHANGED);
}

export function tellTheCorrectedAddress(): void {
  theWay().post(ADDRESS_CORRECTED);
}

export function listenToTheCorrectedAddress(onCorrected: () => void): () => void {
  return theWay().listen(ADDRESS_CORRECTED, onCorrected);
}

const inThisTab = new Set<() => void>();

export function listenToTheOtherTabs(onChange: () => void): () => void {
  inThisTab.add(onChange);
  const stop = theWay().listen(USER_CHANGED, onChange);
  return () => {
    inThisTab.delete(onChange);
    stop();
  };
}

// The tab has found the change itself, before any message: it acts as on a message of another tab.
export function actOnAChangeOfTheUser(): void {
  inThisTab.forEach((onChange) => onChange());
}
