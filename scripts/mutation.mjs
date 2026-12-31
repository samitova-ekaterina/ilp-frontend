import { countMutants, mutantsOf } from './summary.mjs';

/** What a part answers about a change that another part tests. */
export const ANOTHER_PART = 'Another part tests this change.';

// Only the status and the words together: one of them alone is an answer of the part itself.
const isOfAnother = ({ status, statusReason }) =>
  status === 'CompileError' && statusReason === ANOTHER_PART;

// The changes are dealt out as cards, one by one: those of one file, often equally long to test, go to different parts.
export function isOwn(id, { part, parts }) {
  return Number(id) % parts === part - 1;
}

// The settings of one part: all the files, its share of the changes and its own reports. The threshold is checked for all the parts together.
export function partSettings(settings, share) {
  const report = `reports/mutation/part-${share.part}`;
  return {
    ...settings,
    plugins: ['@stryker-mutator/*', './scripts/mutation-share.mjs'],
    checkers: ['share'],
    share,
    reporters: ['clear-text', 'progress', 'html', 'json'],
    // For one part the list of the tests and the table would mislead: they count the changes of the other parts too.
    clearTextReporter: { reportTests: false, reportScoreTable: false },
    htmlReporter: { fileName: `${report}.html` },
    jsonReporter: { fileName: `${report}.json` },
    thresholds: { ...settings.thresholds, break: null },
  };
}

// One report from the reports of the parts, given as pairs: the name of the file and the report in it. Every part names all the changes, and each change must be tested by exactly one part.
export function joinReports(parts, settings) {
  parts.forEach(checkPart);
  const reports = parts.map(([, report]) => report);
  const [first = { files: {} }] = reports;
  const names = Object.keys(first.files);
  const missing = settings.mutate.filter((name) => !names.includes(name));
  const extra = names.filter((name) => !settings.mutate.includes(name));
  if (missing.length + extra.length > 0) {
    throw new Error(
      `The parts do not make the whole. Not checked or with nothing to change: ${list(missing)}; not expected: ${list(extra)}.`,
    );
  }
  checkSources(first, parts);
  const { testFiles, numbers } = joinTests(reports);
  const results = chooseResults(reports.map(changesOf));
  const files = Object.entries(first.files).map(([name, file]) => {
    const mutants = file.mutants.map((mutant) => {
      const { index, result } = results.get(nameOf(name, mutant));
      return renumber(result, numbers[index], parts[index][0]);
    });
    return [name, { ...file, mutants }];
  });
  // The settings and the threshold in a report of a part are those of the part, not of the whole.
  const { thresholds } = settings;
  return { ...first, config: settings, thresholds, files: Object.fromEntries(files), testFiles };
}

/** The page of a part shows the report of this part; in the page of the whole the joined report takes its place. The pages differ in nothing else, so a damaged one is not like the others. */
export function wholePage(pages, report) {
  const frames = pages.map((page) => page.split(/(?<=\n *app\.report = )[^\n]*/));
  if (frames.some((frame) => frame.length !== 2)) {
    throw new Error('The page of a part has no place for the report, or more than one.');
  }
  const [[before, after]] = frames;
  // The script gives the report to this element; without it the page stays empty.
  if (!before.includes('<mutation-test-report-app')) {
    throw new Error('The page of a part has nothing that shows the report.');
  }
  if (frames.some((frame) => frame[0] !== before || frame[1] !== after)) {
    throw new Error('The pages of the parts are not alike: one of them is damaged.');
  }
  // The sign "<" can end the script of the page; as a number it is the same text.
  const text = JSON.stringify(report).replaceAll('<', String.raw`\u003c`);
  return `${before}${text};${after}`;
}

// The share of the detected mutants in per cent, counted as Stryker counts its score.
export function score(report) {
  const { detected, total } = countMutants(report);
  return total === 0 ? 0 : (detected / total) * 100;
}

/** The changes that stopped the run of the tests itself. They have no result, and the score does not show them: Stryker leaves them out. */
export function withoutResult(report) {
  const mutants = mutantsOf(report);
  const stopped = mutants.filter(({ status }) => ['RuntimeError', 'CompileError'].includes(status));
  return { stopped: stopped.length, all: mutants.length };
}

// A threshold that is not a number would let any score pass, so it is a failure too.
export function reaches(percent, least) {
  return typeof least === 'number' && percent >= least;
}

/** The numbers of a part must be right before the join: after it a missing or a repeated one looks like a right one. */
function checkPart([part, report]) {
  const changes = mutantsOf(report).map((mutant) => mutant.id);
  // Stryker counts the changes; the same number written in another way would be one more change.
  const strange = changes.find((id) => !/^(0|[1-9]\d*)$/.test(id));
  if (strange !== undefined) {
    throw new Error(`A change of the report ${part} has a wrong number: '${strange}'.`);
  }
  const tests = Object.values(report.testFiles ?? {}).flatMap((file) =>
    file.tests.map((one) => one.id),
  );
  for (const [what, numbers] of Object.entries({ change: changes, test: tests })) {
    if (
      numbers.some((id) => typeof id !== 'string' || id.trim() === '') ||
      new Set(numbers).size < numbers.length
    ) {
      throw new Error(`A ${what} of the report ${part} has no number of its own.`);
    }
  }
}

/** The parts must have changed the same code: a result about another version of a file would stand beside a text that nobody has tested. */
function checkSources(first, parts) {
  for (const [name, { source }] of Object.entries(first.files)) {
    if (typeof source !== 'string') {
      throw new Error(`The reports of the parts do not show the code of ${name}.`);
    }
    const other = parts.find(([, { files }]) => files[name] && files[name].source !== source);
    if (other !== undefined) {
      throw new Error(`The report ${other[0]} is about another version of ${name} than the first.`);
    }
  }
}

const placeOf = ({ start, end } = {}) => [start?.line, start?.column, end?.line, end?.column];

/** A change in the same words for every part: its number, its file, its place and what it puts there. */
function nameOf(file, { id, location, mutatorName, replacement }) {
  return JSON.stringify([id, file, placeOf(location), mutatorName, replacement]);
}

function changesOf(report) {
  return new Map(
    Object.entries(report.files).flatMap(([file, { mutants }]) =>
      mutants.map((mutant) => [nameOf(file, mutant), mutant]),
    ),
  );
}

/** For every change the part that has tested it and the result. */
function chooseResults(parts) {
  const results = new Map();
  const wrong = {
    'not tested': [],
    'tested more than once': [],
    'left out': [],
    'unknown to a part': [],
  };
  for (const change of new Set(parts.flatMap((part) => [...part.keys()]))) {
    const told = parts.map((part) => part.get(change));
    const tested = [...told.keys()].filter((index) => told[index] && !isOfAnother(told[index]));
    if (told.includes(undefined)) {
      wrong['unknown to a part'].push(change);
    } else if (told.some(({ status }) => status === 'Ignored')) {
      // A setting or a comment in the code can ask Stryker to leave a change out, and the score would not show it. Here a change that no test can notice is described in the README instead.
      wrong['left out'].push(change);
    } else if (tested.length === 0) {
      wrong['not tested'].push(change);
    } else if (tested.length > 1) {
      wrong['tested more than once'].push(change);
    }
    results.set(change, { index: tested[0], result: told[tested[0]] });
  }
  const mistakes = Object.entries(wrong).filter(([, changes]) => changes.length > 0);
  if (mistakes.length > 0) {
    const text = mistakes.map(([what, [one, ...more]]) => `${what}: ${more.length + 1}, as ${one}`);
    throw new Error(
      `The ${parts.length} reports do not make the whole. Of the ${results.size} changes ${text.join('; ')}.`,
    );
  }
  return results;
}

/** The tests of all the parts. Each part numbers its tests anew; a test of two parts is one test, so it gets one number. */
function joinTests(reports) {
  const testFiles = {};
  const all = new Map();
  const numbers = reports.map((report) => {
    const own = new Map();
    for (const [name, file] of Object.entries(report.testFiles ?? {})) {
      testFiles[name] ??= { ...file, tests: [] };
      if (testFiles[name].source !== file.source) {
        throw new Error(`The parts ran different versions of the tests ${name}.`);
      }
      const seen = new Map();
      for (const test of file.tests) {
        const same = JSON.stringify([name, test.name, placeOf(test.location)]);
        // Two tests of one part can look alike, for example the rows of one table: the first is not the second.
        seen.set(same, (seen.get(same) ?? 0) + 1);
        const key = `${same} ${seen.get(same)}`;
        if (!all.has(key)) {
          all.set(key, String(all.size));
          testFiles[name].tests.push({ ...test, id: all.get(key) });
        }
        own.set(test.id, all.get(key));
      }
    }
    return own;
  });
  return { testFiles, numbers };
}

function renumber(mutant, tests, part) {
  const changed = { ...mutant };
  for (const key of ['coveredBy', 'killedBy']) {
    if (mutant[key]) {
      // A change can alter the name of a test, and the list, made before the change, does not know that name. A number, though, comes only from the list: a lost one would name another test.
      const lost = mutant[key].find((test) => !tests.has(test) && /^\d+$/.test(test));
      if (lost !== undefined) {
        throw new Error(
          `A change of the report ${part} names the test ${lost}, and its list of the tests has no such number.`,
        );
      }
      changed[key] = mutant[key].map((test) => tests.get(test) ?? test);
    }
  }
  return changed;
}

function list(names) {
  return names.length === 0 ? 'none' : names.join(', ');
}
