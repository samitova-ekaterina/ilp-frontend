import { countMutants, mutantsOf } from './summary.mjs';

// The files are shared out by their length, the longest first, so that the parts take about the same time.
export function shareOut(files, lengthOf, parts) {
  const shares = Array.from({ length: parts }, () => ({ length: 0, files: [] }));
  const byLength = files
    .map((file) => ({ file, length: lengthOf(file) }))
    .sort((a, b) => b.length - a.length || (a.file < b.file ? -1 : 1));
  for (const { file, length } of byLength) {
    const share = shares.reduce((least, next) => (next.length < least.length ? next : least));
    share.files.push(file);
    share.length += length;
  }
  // An empty part would check nothing, so it is a mistake.
  if (shares.some((share) => share.files.length === 0)) {
    throw new Error(`Too few files for ${parts} parts: ${files.length}.`);
  }
  return shares.map((share) => share.files);
}

// The settings of one part: its own files and reports. The threshold is checked for all the parts together.
export function partSettings(settings, files, part) {
  return {
    ...settings,
    mutate: files,
    reporters: ['clear-text', 'progress', 'html', 'json'],
    htmlReporter: { fileName: `reports/mutation/part-${part}.html` },
    jsonReporter: { fileName: `reports/mutation/part-${part}.json` },
    thresholds: { ...settings.thresholds, break: null },
  };
}

// One report from the reports of the parts; every file of the settings must be in exactly one of them.
export function joinReports(reports, settings) {
  const expected = settings.mutate;
  const names = reports.flatMap((report) => Object.keys(report.files));
  const twice = names.filter((name, index) => names.indexOf(name) !== index);
  const missing = expected.filter((name) => !names.includes(name));
  const extra = names.filter((name) => !expected.includes(name));
  if (twice.length + missing.length + extra.length > 0) {
    throw new Error(
      `The parts do not make the whole. Not checked or with nothing to change: ${list(missing)}; twice: ${list(twice)}; not expected: ${list(extra)}.`,
    );
  }
  reports.forEach(checkPart);
  // The settings and the threshold in a report of a part are those of the part, not of the whole.
  const { thresholds } = settings;
  const joined = { ...reports[0], config: settings, thresholds, files: {}, testFiles: {} };
  // Each part numbers its changes and tests anew. A test of two parts is one test, so it gets one number.
  const numbers = new Map();
  reports.forEach((report, index) => {
    const own = new Map();
    for (const [name, file] of Object.entries(report.testFiles ?? {})) {
      joined.testFiles[name] ??= { ...file, tests: [] };
      if (joined.testFiles[name].source !== file.source) {
        throw new Error(`The parts ran different versions of the tests ${name}.`);
      }
      const seen = new Map();
      for (const test of file.tests) {
        const { start, end } = test.location ?? {};
        const place = [start?.line, start?.column, end?.line, end?.column];
        const same = JSON.stringify([name, test.name, place]);
        // Two tests of one part can look alike, for example the rows of one table: the first is not the second.
        seen.set(same, (seen.get(same) ?? 0) + 1);
        const key = `${same} ${seen.get(same)}`;
        if (!numbers.has(key)) {
          numbers.set(key, String(numbers.size));
          joined.testFiles[name].tests.push({ ...test, id: numbers.get(key) });
        }
        own.set(test.id, numbers.get(key));
      }
    }
    for (const [name, file] of Object.entries(report.files)) {
      const mutants = file.mutants.map((mutant) => renumber(mutant, `${index + 1}-`, own));
      joined.files[name] = { ...file, mutants };
    }
  });
  return joined;
}

// The share of the detected mutants in per cent, counted as Stryker counts its score.
export function score(report) {
  const { detected, total } = countMutants(report);
  return total === 0 ? 0 : (detected / total) * 100;
}

// A threshold that is not a number would let any score pass, so it is a failure too.
export function reaches(percent, least) {
  return typeof least === 'number' && percent >= least;
}

/** The numbers of a part must be right before they are changed: after that a missing or a repeated one looks like a right one. */
function checkPart(report, index) {
  const changes = mutantsOf(report).map((mutant) => mutant.id);
  // Stryker counts the changes; the same number written in another way would be one more change.
  const strange = changes.find((id) => !/^(0|[1-9]\d*)$/.test(id));
  if (strange !== undefined) {
    throw new Error(`A change of the report ${index + 1} has a wrong number: '${strange}'.`);
  }
  const tests = Object.values(report.testFiles ?? {}).flatMap((file) =>
    file.tests.map((one) => one.id),
  );
  for (const [what, numbers] of Object.entries({ change: changes, test: tests })) {
    if (
      numbers.some((id) => typeof id !== 'string' || id.trim() === '') ||
      new Set(numbers).size < numbers.length
    ) {
      throw new Error(`A ${what} of the report ${index + 1} has no number of its own.`);
    }
  }
}

function renumber(mutant, part, tests) {
  const changed = { ...mutant, id: part + mutant.id };
  for (const key of ['coveredBy', 'killedBy']) {
    if (mutant[key]) {
      // A change can alter the name of a test, and the list, made before the change, does not know that name.
      changed[key] = mutant[key].map((test) => tests.get(test) ?? part + test);
    }
  }
  return changed;
}

function list(names) {
  return names.length === 0 ? 'none' : names.join(', ');
}
