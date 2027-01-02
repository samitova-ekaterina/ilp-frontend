import type { MaterialSummaryResponse } from '../../../shared/models/api';
import { logError } from '../../../shared/services/logger';

export type Mark = 'queued' | 'parsed' | 'approved' | 'noExercises' | 'notParsed';

// The parts of the row of a material: some of them stand together, so it is not one status.
export type MaterialView = {
  mark: Mark | null;
  parsing: boolean;
  // Why it is not parsed.
  reason: 'timedOut' | 'failed' | null;
  // The exercises the learners get.
  approved: number;
  placesToCheck: number;
  // Only what is parsed has a report to open.
  hasReport: boolean;
};

const NAME_ONLY: MaterialView = {
  mark: null,
  parsing: false,
  reason: null,
  approved: 0,
  placesToCheck: 0,
  hasReport: false,
};

// The only place where the words of the server become what is seen.
const VIEW_OF_STATUS = new Map<
  string,
  (material: MaterialSummaryResponse) => Partial<MaterialView>
>([
  ['processing', ({ state }) => (state === 'parsing' ? { parsing: true } : { mark: 'queued' })],
  [
    'parsed',
    ({ exerciseCount, pendingFlagCount, approvedExerciseCount }) => {
      if (exerciseCount === 0) {
        return { mark: 'noExercises', hasReport: true };
      }
      const counts = { approved: approvedExerciseCount, placesToCheck: pendingFlagCount };
      const nothingToCheck = pendingFlagCount > 0 ? null : 'parsed';
      return {
        mark: approvedExerciseCount > 0 ? 'approved' : nothingToCheck,
        hasReport: true,
        ...counts,
      };
    },
  ],
  [
    'not_parsed',
    ({ outcome }) => ({
      mark: 'notParsed',
      reason: outcome === 'timed_out' ? 'timedOut' : 'failed',
    }),
  ],
]);

// The server parses one file at a time. After its restart two may be named for a while: only the upper one has the bar.
export function viewsOf(materials: readonly MaterialSummaryResponse[]): MaterialView[] {
  const views = materials.map((material) => ({
    ...NAME_ONLY,
    ...VIEW_OF_STATUS.get(material.status)?.(material),
  }));
  const first = views.findIndex(({ parsing }) => parsing);
  return views.map((view, index) =>
    view.parsing && index !== first ? { ...NAME_ONLY, mark: 'queued' } : view,
  );
}

// A status without a look of its own, as one of a server newer than this page: the row then has only the name.
export function noteUnknownStatuses(materials: readonly MaterialSummaryResponse[]): void {
  materials
    .filter(({ status }) => !VIEW_OF_STATUS.has(status))
    .forEach(({ id, status }) =>
      logError('A material has a status this page does not know', status, { id }),
    );
}

// In the order of the server, which puts the materials without a level last.
export function groupsByLevel<Row>(
  rows: readonly Row[],
  levelOf: (row: Row) => string | null,
): [string | null, Row[]][] {
  const groups = new Map<string | null, Row[]>();
  rows.forEach((row) => {
    const level = levelOf(row);
    groups.set(level, [...(groups.get(level) ?? []), row]);
  });
  return [...groups];
}
