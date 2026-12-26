import type { MeResponse } from '../models/api';
import { atEachNewSession } from './request';

// A value of the saved data and the number of the question that told it; for a lost try, of the last one asked before.
type Learned = { value: string | null; asked: number };

// Only facts are kept, and the verdict follows from all of them, whichever answer came first.
export type Followed = {
  // The moment of the press, and the first question whose answer is newer than what was shown then.
  pressed: number;
  newsFrom: number;
  // The actions which, done in another tab since the press, make this one out of date also with the same data saved.
  outdatedBy: readonly string[];
  // Held back only by a press made later than this one, whatever is saved.
  onlyByALaterPress: boolean;
  // The saved data that the action changes; nothing when no data are compared.
  saved?: (user: MeResponse) => string | null;
  // The value shown at the press and the ones that the own tries without an answer may have left.
  atThePress: Learned[];
  read: Learned[];
  doneElsewhere: boolean;
};

// An action is asked for once at a time, so one of each name waits.
const followed = new Map<string, Followed>();

// A try left without an answer may have been carried out or not: the answer to a question asked after it tells.
let lostTries: { action: string; left: Partial<MeResponse>; asked: number }[] = [];

// Both keep what the user has typed or chosen.
atEachNewSession(() => {
  followed.clear();
  lostTries = [];
});

type Press = Omit<Followed, 'atThePress' | 'read' | 'doneElsewhere'>;

export function followFromThePress(
  action: string,
  known: MeResponse | null | undefined,
  { saved, ...press }: Press,
): Followed {
  const waiting: Followed = { ...press, atThePress: [], read: [], doneElsewhere: false };
  if (saved && known) {
    waiting.saved = saved;
    waiting.atThePress = [
      { value: saved(known), asked: 0 },
      ...lostTries
        .filter((lost) => lost.action === action)
        .map(({ left, asked }) => ({ value: saved({ ...known, ...left }), asked })),
    ];
  }
  followed.set(action, waiting);
  return waiting;
}

// Every value read has to be the one before it or the one of an own try that the question before could not know of.
function isChangedByAnother(atThePress: Learned[], read: Learned[]): boolean {
  let possible = atThePress;
  return read
    .sort((one, other) => one.asked - other.asked)
    .some((now) => {
      const isAnotherChoice = !possible.some(({ value }) => value === now.value);
      possible = [now, ...atThePress.filter((own) => own.asked >= now.asked)];
      return isAnotherChoice;
    });
}

type Shown = { user: MeResponse | null | undefined; asked: number };

// What is shown right before the sending is one more fact, with the number of its own question.
export function isOutOfDate(
  { saved, atThePress, read, doneElsewhere }: Followed,
  { user, asked }: Shown,
): boolean {
  const shown = saved && user ? [{ value: saved(user), asked }] : [];
  return doneElsewhere || isChangedByAnother(atThePress, [...read, ...shown]);
}

export function noteAReading(user: MeResponse, asked: number): void {
  followed.forEach((waiting) => {
    if (waiting.saved && asked >= waiting.newsFrom) {
      waiting.read.push({ value: waiting.saved(user), asked });
    }
  });
}

// What is shown now is newer than the tries lost before its question: whatever they have left is in it.
export function settleTheLostTries(asked: number): void {
  lostTries = lostTries.filter((lost) => lost.asked >= asked);
}

// An action accepted by the server, in this tab or in another one, with the moment of its press.
export function noteAnActionDone(action: string, pressed = Infinity): void {
  lostTries = lostTries.filter((lost) => lost.action !== action);
  followed.forEach((waiting) => {
    if (waiting.outdatedBy.includes(action)) {
      waiting.doneElsewhere ||= !waiting.onlyByALaterPress || pressed >= waiting.pressed;
    }
  });
}

// What the server would hold if it has carried out the try, and the number of the last question asked before.
export function noteALostTry(action: string, left: Partial<MeResponse>, asked: number): void {
  lostTries = [...lostTries, { action, left, asked }];
}
