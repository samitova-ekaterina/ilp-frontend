import { describe, expect, it } from 'vitest';
import type { MeResponse } from '../models/api';
import { teacher } from '../testing/server';
import {
  type Followed,
  followFromThePress,
  isOutOfDate,
  noteALostTry,
  noteAnActionDone,
  noteAReading,
  settleTheLostTries,
} from './laterChoices';
import { startAnotherSession } from './request';

const PRESSED = 1000;
const named = (displayName: string | null): MeResponse => ({ ...teacher, displayName });

function aNameWaits(known: MeResponse | null | undefined = named('Anna'), action = 'name') {
  return followFromThePress(action, known, {
    pressed: PRESSED,
    newsFrom: 0,
    outdatedBy: ['name'],
    onlyByALaterPress: false,
    saved: ({ displayName }) => displayName,
  });
}

// Nothing is shown unless the test says so; the first answer has the number 1.
function isHeld(waiting: Followed, shown?: MeResponse, asked = 0): boolean {
  return isOutOfDate(waiting, { user: shown, asked });
}

function aRefusalWaits() {
  return followFromThePress('statistics-consent', named('Anna'), {
    pressed: PRESSED,
    newsFrom: 0,
    outdatedBy: ['statistics-consent'],
    onlyByALaterPress: true,
  });
}

describe('an action waiting since its press', () => {
  it.each([
    ['nothing was read', [], false],
    ['the same was read', ['Anna'], false],
    ['another value was read', ['Kate'], true],
    ['another value was read, and then the first one again', ['Kate', 'Anna'], true],
    ['the value is gone', [null], true],
  ])('when %s: out of date is %s', (_, names, outOfDate) => {
    const waiting = aNameWaits();

    names.forEach((name, place) => noteAReading(named(name), place + 1));

    expect(isHeld(waiting)).toBe(outOfDate);
  });

  it('is compared with what is shown at its sending too', () => {
    const waiting = aNameWaits();

    expect(isHeld(waiting, named('Anna'))).toBe(false);
    expect(isHeld(waiting, named('Kate'))).toBe(true);
  });

  it.each([null, undefined])('is not compared when the user was %s at the press', (known) => {
    const waiting = followFromThePress('name', known, {
      pressed: PRESSED,
      newsFrom: 0,
      outdatedBy: [],
      onlyByALaterPress: false,
      saved: ({ displayName }) => displayName,
    });

    noteAReading(named('Kate'), 1);

    expect(isHeld(waiting, named('Kate'))).toBe(false);
  });

  it.each([
    ['name', 1, true],
    ['name', PRESSED + 1, true],
    ['language', PRESSED + 1, false],
  ])('when %s was done, pressed at %i: out of date is %s', (done, moment, outOfDate) => {
    const waiting = aNameWaits();

    noteAnActionDone(done, moment);

    expect(isHeld(waiting)).toBe(outOfDate);
  });

  it.each([
    [PRESSED - 1, false],
    [PRESSED, true],
    [PRESSED + 1, true],
  ])(
    'that takes something back is held only by a later press: %i is one: %s',
    (moment, outOfDate) => {
      const waiting = aRefusalWaits();

      noteAReading(named('Kate'), 1);
      noteAnActionDone('statistics-consent', moment);

      expect(isHeld(waiting, named('Kate'))).toBe(outOfDate);
    },
  );

  it('stays held by a later press when an earlier one is heard after it', () => {
    const waiting = aRefusalWaits();

    noteAnActionDone('statistics-consent', PRESSED + 1);
    noteAnActionDone('statistics-consent', PRESSED - 1);

    expect(isHeld(waiting)).toBe(true);
  });

  // Several questions were on their way at once: the order of the answers changes nothing.
  it.each([
    ['another value on the way', ['Kate', 'Anna'], true],
    ['the own try only then carried out', ['Anna', 'First'], false],
    ['the own try, and then the first value again', ['First', 'Anna'], true],
  ])('goes by the order of the questions: %s', (_, [first, second], outOfDate) => {
    noteALostTry('name', { displayName: 'First' }, 1);
    const inOrder = aNameWaits();
    noteAReading(named(first), 1);
    noteAReading(named(second), 2);

    expect(isHeld(inOrder)).toBe(outOfDate);

    const overtaken = aNameWaits();
    noteAReading(named(second), 2);
    noteAReading(named(first), 1);

    expect(isHeld(overtaken)).toBe(outOfDate);
    expect(isHeld(overtaken, named(second), 2)).toBe(outOfDate);
  });

  it.each([
    [4, false],
    [5, true],
  ])('shown from the question 5 on: an answer to the question %i counts: %s', (asked, counts) => {
    const waiting = followFromThePress('name', named('Anna'), {
      pressed: PRESSED,
      newsFrom: 5,
      outdatedBy: [],
      onlyByALaterPress: false,
      saved: ({ displayName }) => displayName,
    });

    noteAReading(named('Kate'), asked);

    expect(isHeld(waiting, named('Anna'))).toBe(counts);
  });
});

describe('a try left without an answer', () => {
  it.each([
    ['what it would leave', 'First', false],
    ['what was there before it', 'Anna', false],
    ['anything else', 'Kate', true],
  ])('lets the next one go over %s', (_, name, outOfDate) => {
    noteALostTry('name', { displayName: 'First' }, 1);
    const waiting = aNameWaits();

    noteAReading(named(name), 2);

    expect(isHeld(waiting)).toBe(outOfDate);
  });

  it('is one of several: each of them may have been carried out', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    noteALostTry('name', { displayName: 'Second' }, 1);

    expect(isHeld(aNameWaits(), named('First'))).toBe(false);
    expect(isHeld(aNameWaits(), named('Second'))).toBe(false);
  });

  it('explains one change: back to the value before it is a choice of another tab', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    const waiting = aNameWaits();

    noteAReading(named('First'), 2);
    noteAReading(named('Anna'), 3);

    expect(isHeld(waiting)).toBe(true);
  });

  it.each([
    ['asked after it', 2, true],
    ['asked before it', 1, false],
  ])(
    'is settled once the answer to a question %s is shown: the same value is then of another tab',
    (_, asked, outOfDate) => {
      noteALostTry('name', { displayName: 'First' }, 1);
      settleTheLostTries(asked);
      const waiting = aNameWaits(named('Kate'));

      noteAReading(named('First'), 3);

      expect(isHeld(waiting)).toBe(outOfDate);
    },
  );

  it('is not settled by an answer not shown: the next press does not know of it', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    noteAReading(named('First'), 2);
    const waiting = aNameWaits();

    noteAReading(named('First'), 3);

    expect(isHeld(waiting)).toBe(false);
  });

  it('still counts for an action waiting when the answer to an earlier question comes', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    const waiting = aNameWaits();

    noteAReading(named('Anna'), 1);
    noteAReading(named('First'), 2);

    expect(isHeld(waiting)).toBe(false);
  });

  it('is settled by the next one accepted, and says nothing of another action', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    expect(isHeld(aNameWaits(named('Anna'), 'language'), named('First'))).toBe(true);

    noteAnActionDone('language');
    expect(isHeld(aNameWaits(), named('First'))).toBe(false);

    noteAnActionDone('name');
    expect(isHeld(aNameWaits(), named('First'))).toBe(true);
  });

  it('is forgotten with its session, and so is what waits', () => {
    noteALostTry('name', { displayName: 'First' }, 1);
    const ofTheUserBefore = aNameWaits();

    startAnotherSession();

    noteAReading(named('Kate'), 2);
    expect(isHeld(ofTheUserBefore)).toBe(false);
    expect(isHeld(aNameWaits(), named('First'))).toBe(true);
  });
});
