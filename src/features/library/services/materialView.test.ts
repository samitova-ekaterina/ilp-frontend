import { expect, it } from 'vitest';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { inTheLibrary } from '../../../shared/testing/server';
import { groupsByLevel, noteUnknownStatuses, viewsOf } from './materialView';

const NOTHING = {
  mark: null,
  parsing: false,
  reason: null,
  approved: 0,
  placesToCheck: 0,
  hasReport: false,
};
const queued = { status: 'processing', state: 'queued' };
const parsing = { status: 'processing', state: 'parsing' };

it.each([
  ['in the queue', queued, { mark: 'queued' }],
  ['processed, of a server that names no state', { status: 'processing' }, { mark: 'queued' }],
  ['parsed now', parsing, { parsing: true }],
  ['parsed with nothing to check', {}, { mark: 'parsed', hasReport: true }],
  ['parsed with places to check', { pendingFlagCount: 2 }, { placesToCheck: 2, hasReport: true }],
  ['parsed without exercises', { exerciseCount: 0 }, { mark: 'noExercises', hasReport: true }],
  [
    'approved with nothing to check',
    { approvedExerciseCount: 5 },
    { mark: 'approved', approved: 5, hasReport: true },
  ],
  [
    'approved with places to check again',
    { approvedExerciseCount: 3, pendingFlagCount: 2 },
    { mark: 'approved', approved: 3, placesToCheck: 2, hasReport: true },
  ],
  [
    'not parsed for the time',
    { status: 'not_parsed', outcome: 'timed_out' },
    { mark: 'notParsed', reason: 'timedOut' },
  ],
  [
    'not parsed for a failure',
    { status: 'not_parsed', outcome: 'failed' },
    { mark: 'notParsed', reason: 'failed' },
  ],
  [
    'not parsed for a reason not known here',
    { status: 'not_parsed', outcome: 'eaten' },
    { mark: 'notParsed', reason: 'failed' },
  ],
  ['in a status not known here', { status: 'text_not_extracted', pendingFlagCount: 2 }, {}],
])('gives the parts of the row of a material %s', (_, state, parts) => {
  const [view] = viewsOf([inTheLibrary('Food', state)]);

  expect(view).toEqual({ ...NOTHING, ...parts });
});

it('shows one bar at a time: of two materials parsed at once the upper one has it', () => {
  const views = viewsOf([
    inTheLibrary('Food', queued),
    inTheLibrary('Clothes', parsing),
    inTheLibrary('Travel', parsing),
  ]);

  expect(views.map((view) => view.parsing)).toEqual([false, true, false]);
  expect(views.map((view) => view.mark)).toEqual(['queued', null, 'queued']);
});

it('puts the materials under their levels in the order of the server, those without a level apart', () => {
  const [food, family, travel, draft] = [
    inTheLibrary('Food', { level: 'A1' }),
    inTheLibrary('Family', { level: 'A1' }),
    inTheLibrary('Travel', { level: 'B1' }),
    inTheLibrary('Draft', { level: null }),
  ];

  const groups = groupsByLevel([food, family, travel, draft], ({ level }) => level);

  expect(groups).toEqual([
    ['A1', [food, family]],
    ['B1', [travel]],
    [null, [draft]],
  ]);
});

it('notes a status not known here in the log of the browser, and no known one', () => {
  const log = silenceTheErrorLog();

  noteUnknownStatuses([
    inTheLibrary('Food'),
    inTheLibrary('Travel', queued),
    inTheLibrary('Work', { status: 'not_parsed' }),
    inTheLibrary('Scan', { status: 'text_not_extracted' }),
  ]);

  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(
    '[ILP] A material has a status this page does not know',
    'text_not_extracted',
    { id: 'id-of-Scan' },
  );
});
