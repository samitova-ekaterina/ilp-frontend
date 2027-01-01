import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import type { MaterialSummaryResponse } from '../../../shared/models/api';
import { isApiError } from '../../../shared/services/request';
import { tellTheFailure } from './failure';
import { readMaterial, type ReadMaterial } from './material';

const PROCESSING = 'processing';
const NOT_FOUND = 404;
const SHORTEST_PAUSE_SECONDS = 1;
// The server asks for seconds; a longer pause could only come by mistake, and the row would stand still.
const LONGEST_PAUSE_SECONDS = 60;

type Watched = Pick<MaterialSummaryResponse, 'id' | 'state'>;

// Deleted in another tab or on another device: that is a change too, not a failure.
async function readOrDeleted(reading: Promise<ReadMaterial>): Promise<ReadMaterial | null> {
  try {
    return await reading;
  } catch (error) {
    if (isApiError(error) && error.status === NOT_FOUND) {
      return null;
    }
    throw error;
  }
}

function hasChanged({ state }: Watched, answer: ReadMaterial | null): boolean {
  return (
    answer === null || answer.material.status !== PROCESSING || answer.material.state !== state
  );
}

// The longest time the server has named, or a second when it has named none.
function pauseAfter(answers: readonly (ReadMaterial | null)[]): number {
  const named = answers.map((answer) => answer?.retryAfterSeconds ?? 0);
  return Math.min(Math.max(SHORTEST_PAUSE_SECONDS, ...named), LONGEST_PAUSE_SECONDS);
}

// Asks about the materials in the queue or parsed now until each of them is ready. A row is drawn from the list alone:
// an answer only tells that the lists are out of date. `readAgain` says whether they could be read.
export function useParsingWatch(
  materials: readonly MaterialSummaryResponse[],
  readAgain: () => Promise<boolean>,
): void {
  const client = useQueryClient();
  const readTheLists = useEffectEvent(readAgain);
  // Both outlive a round: a new one begins with each change of the materials that are asked about.
  const pause = useRef(SHORTEST_PAUSE_SECONDS);
  const hasFailed = useRef(false);
  const watched = JSON.stringify(
    materials
      .filter(({ status }) => status === PROCESSING)
      .map(({ id, state }): Watched => ({ id, state })),
  );
  useEffect(() => {
    const own = JSON.parse(watched) as Watched[];
    // After a failure nothing is asked until the page is opened again.
    if (own.length === 0 || hasFailed.current) {
      return;
    }
    let timer: number | undefined;
    // Waiting for its time; otherwise a question is on its way, or a failure has ended the watch.
    let isWaiting = false;
    let isLeft = false;
    const wait = () => {
      isWaiting = true;
      timer = window.setTimeout(ask, pause.current * 1000);
    };
    async function ask(): Promise<void> {
      // In a hidden tab nobody looks: the question is asked at the return.
      if (document.visibilityState === 'hidden') {
        return;
      }
      isWaiting = false;
      try {
        const answers = await Promise.all(
          own.map(({ id }) => readOrDeleted(readMaterial(client, id))),
        );
        if (isLeft) {
          return;
        }
        pause.current = pauseAfter(answers);
        const isOutOfDate = own.some((one, index) => hasChanged(one, answers[index]));
        if (isOutOfDate && !(await readTheLists())) {
          hasFailed.current = true;
        } else if (!isLeft) {
          wait();
        }
      } catch (error) {
        if (!isLeft) {
          hasFailed.current = true;
          tellTheFailure(error);
        }
      }
    }
    // Hidden: the timer stops, and the time of the question comes with the return.
    const onAChangeOfSight = () => {
      if (isWaiting) {
        window.clearTimeout(timer);
        void ask();
      }
    };
    wait();
    document.addEventListener('visibilitychange', onAChangeOfSight);
    return () => {
      isLeft = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onAChangeOfSight);
    };
  }, [client, watched]);
}
