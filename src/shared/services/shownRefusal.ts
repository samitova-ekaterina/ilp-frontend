import { useEffect, useState } from 'react';
import type { Refusal } from './refusals';

const SECOND = 1000;

type Shown = { refusal: Refusal; until: number | null };

function secondsLeft(until: number, now: number): number {
  return Math.ceil((until - now) / SECOND);
}

// A refusal of a form stays until the next try; a pause is counted from the answer and ends by itself.
export function useShownRefusal() {
  const [shown, setShown] = useState<Shown | null>(null);
  // The time of the last count, so that the shown number follows the clock; a pause sets it when it is shown.
  const [now, setNow] = useState(0);
  const until = shown?.until ?? null;

  useEffect(() => {
    if (until === null) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      const time = Date.now();
      if (secondsLeft(until, time) <= 0) {
        setShown(null);
      } else {
        setNow(time);
      }
    }, SECOND);
    return () => window.clearInterval(timer);
  }, [until]);

  return {
    refusal:
      shown &&
      (until === null
        ? shown.refusal
        : { ...shown.refusal, waitSeconds: Math.max(1, secondsLeft(until, now)) }),
    waiting: until !== null,
    show: (refusal: Refusal) => {
      const wait = refusal.waitSeconds;
      const time = Date.now();
      setNow(time);
      setShown({ refusal, until: wait === null ? null : time + wait * SECOND });
    },
    clear: () => setShown(null),
  };
}
