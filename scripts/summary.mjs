// A report that is cut, contradicts itself or lacks a number is refused here: a number read from it would look like a result.
function expect(right, message) {
  if (!right) {
    throw new Error(message);
  }
}

const isCount = (number) => Number.isInteger(number) && number >= 0;

const MARKUP =
  /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<\?[^]*?\?>|<\/(?<closed>[\w:.-]+)\s*>|<(?<opened>[\w:.-]+)(?<attributes>(?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(?<empty>\/?)>|[^<]+/gy;

/** The elements of a report in their order; a report that is not whole is refused. */
function elementsOf(xml) {
  const elements = [];
  const open = [];
  let end = 0;
  let roots = 0;
  for (const match of xml.matchAll(MARKUP)) {
    end = match.index + match[0].length;
    const { closed, opened, attributes, empty } = match.groups;
    if (closed) {
      expect(open.pop() === closed, `</${closed}> closes nothing.`);
    } else if (opened) {
      roots += open.length === 0 ? 1 : 0;
      const pairs = attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g);
      const values = Object.fromEntries([...pairs].map(([, key, one, two]) => [key, one ?? two]));
      elements.push({ name: opened, values });
      if (!empty) {
        open.push(opened);
      }
    }
  }
  expect(end === xml.length && roots === 1 && open.length === 0, 'The report is not whole.');
  return elements;
}

// The numbers of a JUnit report: every <testsuite> element carries its own counts.
export function countTests(xml) {
  const elements = elementsOf(xml.replace(/^\uFEFF/, ''));
  expect(/^testsuites?$/.test(elements[0].name), 'This is not a report of tests.');
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  for (const { values } of elements.filter(({ name }) => name === 'testsuite')) {
    const [all, failures, errors, left] = ['tests', 'failures', 'errors', 'skipped'].map((name) => {
      expect(/^\d+$/.test(values[name]), `A suite has no right number of ${name}.`);
      return Number(values[name]);
    });
    expect(
      failures + errors + left <= all,
      'A suite has more failed and skipped tests than tests.',
    );
    tests += all;
    failed += failures + errors;
    skipped += left;
  }
  // The root repeats the sums; a report that lost a suite does not agree with it.
  const { name, values } = elements[0];
  const agrees = (key, sum) => values[key] === undefined || Number(values[key]) === sum;
  expect(
    name === 'testsuite' || agrees('tests', tests),
    'The suites do not make the whole report.',
  );
  return { passed: tests - failed - skipped, failed, skipped };
}

export function lineCoverage(coverage) {
  const { pct } = coverage.total.lines;
  expect(typeof pct === 'number' && pct >= 0 && pct <= 100, `The coverage is '${pct}'.`);
  return pct;
}

const DETECTED = ['Killed', 'Timeout'];
const MISSED = ['Survived', 'NoCoverage'];
// Counted as Stryker counts its score: a mutant that could not be built or run or was ignored is left out.
const LEFT_OUT = ['Ignored', 'CompileError', 'RuntimeError'];

export function countMutants(report) {
  const statuses = Object.values(report.files).flatMap((file) =>
    file.mutants.map((mutant) => mutant.status),
  );
  const known = [...DETECTED, ...MISSED, ...LEFT_OUT];
  // Left out without a word, a mutant of another kind would raise the score.
  const unknown = statuses.filter((status) => !known.includes(status));
  expect(unknown.length === 0, `Mutants without a known result: ${unknown.join(', ')}.`);
  const detected = statuses.filter((status) => DETECTED.includes(status)).length;
  const missed = statuses.filter((status) => MISSED.includes(status)).length;
  return { detected, total: detected + missed };
}

export function countVulnerabilities(audit) {
  const { critical, high, moderate, low } = audit.metadata.vulnerabilities;
  const counts = { packages: audit.metadata.dependencies.total, critical, high, moderate, low };
  expect(Object.values(counts).every(isCount), 'The report of the libraries lacks a number.');
  return counts;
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
