import { expect, it } from 'vitest';
import type { ParsingReportResponse } from '../../../shared/models/api';
import { theReport } from '../../../shared/testing/server';
import { viewOfTheReport } from './reportView';

const NOTHING_LEFT = {
  pendingFlagCount: 0,
  readyExerciseCount: 0,
  approvedExerciseCount: 0,
  reasons: [],
  tasks: { total: 0, recognized: 0, flagged: 0, notParsed: 0 },
};
const recognised = { total: 8, recognized: 8, flagged: 0, notParsed: 0 };

it.each<[string, Partial<ParsingReportResponse>, ReturnType<typeof viewOfTheReport>]>([
  ['has places to check', {}, { instead: null, next: 'check' }],
  [
    'has places to check in exercises without tasks',
    { ...NOTHING_LEFT, pendingFlagCount: 1 },
    { instead: null, next: 'check' },
  ],
  [
    'is approved in part and has places to check',
    { approvedExerciseCount: 2 },
    { instead: null, next: 'check' },
  ],
  [
    'has only ready exercises',
    { ...NOTHING_LEFT, readyExerciseCount: 3, tasks: recognised },
    { instead: null, next: 'continue' },
  ],
  [
    'has a ready exercise without tasks',
    { ...NOTHING_LEFT, readyExerciseCount: 1 },
    { instead: null, next: 'continue' },
  ],
  [
    'is approved',
    { ...NOTHING_LEFT, approvedExerciseCount: 3, tasks: recognised },
    { instead: null, next: null },
  ],
  [
    'is approved with an exercise without tasks',
    { ...NOTHING_LEFT, approvedExerciseCount: 1 },
    { instead: null, next: null },
  ],
  [
    'has no exercises',
    { ...NOTHING_LEFT, exerciseCount: 0 },
    { instead: 'noExercises', next: 'upload' },
  ],
  [
    'has only exercises that are excluded or empty',
    NOTHING_LEFT,
    { instead: 'nothingLeft', next: 'upload' },
  ],
  [
    'has only exercises without a type',
    { ...NOTHING_LEFT, tasks: { total: 12, recognized: 0, flagged: 0, notParsed: 12 } },
    { instead: null, next: 'upload' },
  ],
])('of a material that %s gives what to show and where to go', (_, numbers, view) => {
  expect(viewOfTheReport(theReport(numbers))).toEqual(view);
});
