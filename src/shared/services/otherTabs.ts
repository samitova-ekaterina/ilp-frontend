import { uniqueName } from './uniqueName';

// The tabs of one browser share the cookie of the session, so a sign-in or a sign-out in one changes the user of all.
export const USER_CHANNEL = 'ilp.user';
// This message names nothing of the user: a tab that gets it asks the server itself who is signed in now.
export const USER_CHANGED = 'user-changed';
// A browser without the channel tells the other tabs through its storage: a new value of the key reaches each of them.
export const USER_CHANGED_KEY = 'ilp.user-changed';

// The same user has changed the own data in another tab: this message names neither the user nor the data.
export const PROFILE_CHANGED = 'profile-changed';
export const PROFILE_CHANGED_KEY = 'ilp.profile-changed';

// A new password by a letter: it may have ended the session of this user and lifted the pause of the sign-in.
export const NEW_PASSWORD = 'new-password';
export const NEW_PASSWORD_KEY = 'ilp.new-password';

// The user has left a group in another tab: the groups are read anew.
export const LINKS_CHANGED = 'learning-links-changed';
export const LINKS_CHANGED_KEY = 'ilp.learning-links-changed';

// An action the server has accepted in one tab: the same one still waiting in another tab is out of date.
export const ACTION_DONE_KEY = 'ilp.action-done';

type Message =
  typeof USER_CHANGED | typeof PROFILE_CHANGED | typeof NEW_PASSWORD | typeof LINKS_CHANGED;

const KEY_OF: Record<Message, string> = {
  [USER_CHANGED]: USER_CHANGED_KEY,
  [PROFILE_CHANGED]: PROFILE_CHANGED_KEY,
  [NEW_PASSWORD]: NEW_PASSWORD_KEY,
  [LINKS_CHANGED]: LINKS_CHANGED_KEY,
};

// A correction of the own address in one tab, told to the others: with it they know the new address for the same user.
export type Correction = { address: string; state: 'sent' | 'accepted' | 'failed' };

// Only the name of the action and the moment of its press, never what was saved.
export type ActionDone = { done: string; pressedAt: number };

type Way = {
  // The storage may fill up or close at any time after the tab has opened, so a message through it may never come.
  sure: boolean;
  tell: (message: Message) => void;
  hear: (message: Message, heard: () => void) => () => void;
  tellTheCorrection: (correction: Correction) => void;
  hearTheCorrection: (heard: (correction: Correction) => void) => () => void;
  tellTheActionDone: (action: ActionDone) => void;
  hearTheActionDone: (heard: (action: ActionDone) => void) => () => void;
};

function isACorrection(message: unknown): message is Correction {
  return typeof message === 'object' && message !== null && 'address' in message;
}

function isAnActionDone(message: unknown): message is ActionDone {
  return typeof message === 'object' && message !== null && 'done' in message;
}

function theChannel(): Way {
  const channel = new BroadcastChannel(USER_CHANNEL);
  const onEachMessage = (onMessage: (event: MessageEvent<unknown>) => void) => {
    channel.addEventListener('message', onMessage);
    return () => channel.removeEventListener('message', onMessage);
  };
  return {
    sure: true,
    tell: (message) => channel.postMessage(message),
    hear: (message, heard) =>
      onEachMessage(({ data }) => {
        if (data === message) {
          heard();
        }
      }),
    // The address lives only in the open tabs of the application: the channel keeps nothing.
    tellTheCorrection: (correction) => channel.postMessage(correction),
    hearTheCorrection: (heard) =>
      onEachMessage(({ data }) => {
        if (isACorrection(data)) {
          heard(data);
        }
      }),
    tellTheActionDone: (action) => channel.postMessage(action),
    hearTheActionDone: (heard) =>
      onEachMessage(({ data }) => {
        if (isAnActionDone(data)) {
          heard(data);
        }
      }),
  };
}

// A private window may refuse the storage: then nothing is told or heard through it, and each change is checked.
function theStorage(): Way {
  const write = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Nothing to do: a tab that hears only through the storage checks the user itself before each change.
    }
  };
  const tell = (message: Message) => write(KEY_OF[message], uniqueName());
  const onEachValue = (key: string, heard: (value: string | null) => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        heard(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  };
  return {
    sure: false,
    tell,
    hear: (message, heard) => onEachValue(KEY_OF[message], () => heard()),
    // No address is written into the storage: the other tabs start anew with the corrected user,
    // and do not take someone who gets the earlier address later for the same user.
    tellTheCorrection: ({ state }) => {
      if (state === 'accepted') {
        tell(USER_CHANGED);
      }
    },
    hearTheCorrection: () => () => {},
    // The value is another one each time, so the same action done twice is heard twice.
    tellTheActionDone: ({ done, pressedAt }) =>
      write(ACTION_DONE_KEY, `${done} ${pressedAt} ${uniqueName()}`),
    hearTheActionDone: (heard) =>
      onEachValue(ACTION_DONE_KEY, (value) => {
        const [name, pressedAt] = String(value).split(' ');
        heard({ done: name, pressedAt: Number(pressedAt) });
      }),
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
  theWay().tell(USER_CHANGED);
}

export function tellTheChangeOfTheProfile(): void {
  theWay().tell(PROFILE_CHANGED);
}

export function listenToTheChangesOfTheProfile(heard: () => void): () => void {
  return theWay().hear(PROFILE_CHANGED, heard);
}

export function tellTheNewPassword(): void {
  theWay().tell(NEW_PASSWORD);
}

export function listenToTheNewPasswords(heard: () => void): () => void {
  return theWay().hear(NEW_PASSWORD, heard);
}

export function tellTheChangeOfTheLinks(): void {
  theWay().tell(LINKS_CHANGED);
}

export function listenToTheChangesOfTheLinks(heard: () => void): () => void {
  return theWay().hear(LINKS_CHANGED, heard);
}

export function tellTheCorrection(correction: Correction): void {
  theWay().tellTheCorrection(correction);
}

export function listenToTheCorrections(heard: (correction: Correction) => void): () => void {
  return theWay().hearTheCorrection(heard);
}

export function tellTheActionDone(action: ActionDone): void {
  theWay().tellTheActionDone(action);
}

export function listenToTheActionsDone(heard: (action: ActionDone) => void): () => void {
  return theWay().hearTheActionDone(heard);
}

const inThisTab = new Set<() => void>();

export function listenToTheOtherTabs(onChange: () => void): () => void {
  inThisTab.add(onChange);
  const stop = theWay().hear(USER_CHANGED, onChange);
  return () => {
    inThisTab.delete(onChange);
    stop();
  };
}

// The tab has found the change itself, before any message: it acts as on a message of another tab.
export function actOnAChangeOfTheUser(): void {
  inThisTab.forEach((onChange) => onChange());
}
