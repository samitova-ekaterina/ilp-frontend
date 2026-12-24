// A report that is cut, contradicts itself or lacks a number is refused here: a number read from it would look like a result.
function expect(right, message) {
  if (!right) {
    throw new Error(message);
  }
}

const isCount = (number) => Number.isInteger(number) && number >= 0;

const MARKUP =
  /<!--[^]*?-->|<\?[^]*?\?>|<\/(?<closed>[\w:.-]+)\s*>|<(?<opened>[\w:.-]+)(?<attributes>(?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(?<empty>\/?)>|(?<text><!\[CDATA\[[^]*?\]\]>|[^<]+)/gy;

/** The root of a report with its elements; a report that is not whole, or is not one report, is refused. */
function rootOf(xml) {
  const top = { elements: [] };
  const open = [top];
  let end = 0;
  for (const match of xml.matchAll(MARKUP)) {
    end = match.index + match[0].length;
    const { closed, opened, attributes, empty, text } = match.groups;
    if (closed) {
      expect(open.length > 1 && open.pop().name === closed, `</${closed}> closes nothing.`);
    } else if (opened) {
      const pairs = [...attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)];
      const values = Object.fromEntries(pairs.map(([, key, one, two]) => [key, one ?? two]));
      expect(Object.keys(values).length === pairs.length, `<${opened}> names a value twice.`);
      const element = { name: opened, values, elements: [] };
      open.at(-1).elements.push(element);
      if (!empty) {
        open.push(element);
      }
    } else if (text) {
      expect(open.length > 1 || text.trim() === '', 'There is a text outside the report.');
      open.at(-1).text ||= text.trim() !== '';
    }
  }
  expect(
    end === xml.length && open.length === 1 && top.elements.length === 1,
    'The report is not whole.',
  );
  return top.elements[0];
}

/** An element with everything in it. */
const allOf = (element) => [element, ...element.elements.flatMap(allOf)];
const holds = (element, ...names) => element.elements.some(({ name }) => names.includes(name));

const PLACED = ['testsuite', 'testcase', 'failure', 'error', 'skipped'];
const COUNTS = ['tests', 'failures', 'errors', 'skipped'];

/** The counts that an element of a report names itself. */
function countsOf({ name, values }, names = COUNTS) {
  return names.map((count) => {
    expect(/^\d+$/.test(values[count]), `<${name}> has no right number of ${count}.`);
    return Number(values[count]);
  });
}

/**
 * The numbers of a JUnit report as Vitest and Playwright write it: a root with suites, a suite with its tests. Every number stands in it
 * more than once, in the root, in the suite and as the tests themselves, and all must agree.
 */
export function countTests(xml) {
  const root = rootOf(xml.replace(/^\uFEFF/, ''));
  const suites = root.elements;
  expect(
    root.name === 'testsuites' &&
      !root.text &&
      suites.length > 0 &&
      suites.every((one) => one.name === 'testsuite'),
    'This is not a report of tests.',
  );
  const sums = [0, 0, 0, 0];
  for (const suite of suites) {
    const counts = countsOf(suite);
    const [tests, failures, errors, skipped] = counts;
    const cases = suite.elements.filter((one) => one.name === 'testcase');
    const ended = (...names) => cases.filter((one) => holds(one, ...names)).length;
    // A test has one outcome, whatever the number of its messages is.
    expect(
      tests === cases.length &&
        failures === ended('failure') &&
        errors === ended('error') &&
        skipped === ended('skipped') &&
        failures + errors + skipped === ended('failure', 'error', 'skipped'),
      'The numbers of a suite are not those of its tests.',
    );
    // Anywhere else a test or its outcome would not be counted.
    const right = [suite, ...cases, ...cases.flatMap((one) => one.elements)];
    expect(
      !suite.text &&
        allOf(suite).every((one) => right.includes(one) || !PLACED.includes(one.name)) &&
        !cases.some((one) => holds(one, 'testsuite', 'testcase')),
      'A test or its outcome stands in a wrong place.',
    );
    counts.forEach((count, index) => (sums[index] += count));
  }
  // Vitest does not write the skipped tests into the root.
  const named = COUNTS.filter((name) => name !== 'skipped' || name in root.values);
  expect(
    countsOf(root, named).every((count, index) => count === sums[index]),
    'The suites do not make the whole report.',
  );
  const [tests, failures, errors, skipped] = sums;
  expect(tests > 0, 'There is no test in the report.');
  return { passed: tests - failures - errors - skipped, failed: failures + errors, skipped };
}

/** The share has two decimals and the rest is left out, so only a whole coverage is 100. */
const shareOf = ({ total, covered }) => Math.floor((1000 * 100 * covered) / total / 10) / 100;

/** The numbers of a file or of the whole report agree. A file without lines, such as one with types only, has 0 or 100 per cent. */
const agree = ({ total, covered, pct }) =>
  isCount(total) &&
  isCount(covered) &&
  covered <= total &&
  (total === 0 ? [0, 100].includes(pct) : pct === shareOf({ total, covered }));

export function lineCoverage({ total: all, ...files }) {
  const { total, covered, pct } = all.lines;
  for (const [file, { lines }] of Object.entries(files)) {
    expect(agree(lines), `The coverage of ${file} contradicts itself.`);
  }
  const sumOf = (count) => Object.values(files).reduce((sum, { lines }) => sum + lines[count], 0);
  expect(
    agree(all.lines) && total > 0 && total === sumOf('total') && covered === sumOf('covered'),
    `The coverage is '${pct}' with ${covered} of ${total} lines, and its files hold ${sumOf('covered')} of ${sumOf('total')}.`,
  );
  return pct;
}

const DETECTED = ['Killed', 'Timeout'];
const MISSED = ['Survived', 'NoCoverage'];
// Counted as Stryker counts its score: a mutant that could not be built or run or was ignored is left out.
const LEFT_OUT = ['Ignored', 'CompileError', 'RuntimeError'];

/** The mutants of a report by their files. A file without a mutant and a mutant without a number of its own would change the share unseen. */
export function mutantsOf(report) {
  const files = Object.entries(report.files);
  expect(files.length > 0, 'There is no file in the report.');
  return files.flatMap(([file, { mutants }]) => {
    expect(Array.isArray(mutants) && mutants.length > 0, `No change was tried in ${file}.`);
    const numbers = mutants.map((mutant) => mutant.id);
    expect(
      numbers.every((id) => typeof id === 'string' && id.trim() !== '') &&
        new Set(numbers).size === numbers.length,
      `A mutant of ${file} has no number of its own.`,
    );
    return mutants;
  });
}

export function countMutants(report) {
  const mutants = mutantsOf(report);
  const statuses = mutants.map((mutant) => mutant.status);
  const known = [...DETECTED, ...MISSED, ...LEFT_OUT];
  // Left out without a word, a mutant of another kind would raise the score.
  const unknown = statuses.filter((status) => !known.includes(status));
  expect(unknown.length === 0, `Mutants without a known result: ${unknown.join(', ')}.`);
  const detected = statuses.filter((status) => DETECTED.includes(status)).length;
  const missed = statuses.filter((status) => MISSED.includes(status)).length;
  return { detected, total: detected + missed };
}

/** npm looks at every package of package-lock.json, where the application itself has the empty name. */
export function countPackages(lock) {
  return Object.keys(lock.packages).filter((name) => name !== '').length;
}

export function countVulnerabilities(audit) {
  const { info, low, moderate, high, critical, total } = audit.metadata.vulnerabilities;
  const packages = audit.metadata.dependencies.total;
  const counts = [info, low, moderate, high, critical];
  expect(
    [packages, total, ...counts].every(isCount),
    'The report of the libraries lacks a number.',
  );
  expect(
    counts.reduce((sum, count) => sum + count, 0) === total,
    'The vulnerabilities do not make their total.',
  );
  // The list below the numbers holds every vulnerable package with its severity.
  const listed = Object.values(audit.vulnerabilities).map(({ severity }) => severity);
  expect(
    listed.length === total &&
      Object.entries({ info, low, moderate, high, critical }).every(
        ([name, count]) => listed.filter((severity) => severity === name).length === count,
      ),
    'The vulnerabilities are not those of the list.',
  );
  return { packages, critical, high, moderate, low, info };
}

// The words GitHub uses for the outcome of a step, turned into the words of the summary. A step that did not start has none.
export function outcome(step) {
  const words = { success: 'passed', failure: 'failed', cancelled: 'cancelled' };
  return ['', 'skipped', undefined].includes(step) ? 'not run' : (words[step] ?? 'unknown');
}

export function table(rows) {
  return [
    '| Check | Result |',
    '| --- | --- |',
    ...rows.map(([check, result]) => `| ${check} | ${result} |`),
  ].join('\n');
}
