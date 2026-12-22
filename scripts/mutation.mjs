import { countMutants } from './summary.mjs';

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
  // The settings and the threshold in a report of a part are those of the part, not of the whole.
  const { thresholds } = settings;
  const joined = { ...reports[0], config: settings, thresholds, files: {}, testFiles: {} };
  reports.forEach((report, index) => {
    // Each part numbers its changes and tests anew, so the number of the part goes before them.
    const ownId = (id) => `${index + 1}-${id}`;
    for (const [name, file] of Object.entries(report.files)) {
      joined.files[name] = {
        ...file,
        mutants: file.mutants.map((mutant) => renumber(mutant, ownId)),
      };
    }
    for (const [name, file] of Object.entries(report.testFiles ?? {})) {
      const known = joined.testFiles[name] ?? { ...file, tests: [] };
      const tests = file.tests.map((test) => ({ ...test, id: ownId(test.id) }));
      joined.testFiles[name] = { ...known, tests: [...known.tests, ...tests] };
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

function renumber(mutant, ownId) {
  const changed = { ...mutant, id: ownId(mutant.id) };
  for (const key of ['coveredBy', 'killedBy']) {
    if (mutant[key]) {
      changed[key] = mutant[key].map(ownId);
    }
  }
  return changed;
}

function list(names) {
  return names.length === 0 ? 'none' : names.join(', ');
}
