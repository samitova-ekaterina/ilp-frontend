import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { score } from './mutation.mjs';
import {
  countMutants,
  countTests,
  countVulnerabilities,
  lineCoverage,
  outcome,
  table,
} from './summary.mjs';

const CASES = {
  passed: '<testcase name="a"></testcase>',
  failure: '<testcase name="a"><failure message="b">c</failure><failure message="d"/></testcase>',
  error: "<testcase name='a'><error/></testcase>",
  skipped: '<testcase name="a"><properties><property/></properties><skipped/></testcase>',
};
const values = (counts) =>
  Object.entries(counts)
    .map(([name, count]) => ` ${name}="${count}"`)
    .join('');

/** A suite with these tests; the changes spoil its numbers. */
function suite(cases, changes = {}) {
  const count = (kind) => cases.filter((name) => name === kind).length;
  const counts = {
    tests: cases.length,
    failures: count('failure'),
    errors: count('error'),
    skipped: count('skipped'),
    ...changes,
  };
  return `<testsuite name="a.test.ts"${values(counts)}>${cases.map((name) => CASES[name]).join('\n')}</testsuite>`;
}

/** A report as Playwright writes it; with `skipped: undefined` left out, as Vitest writes it. */
function reportOf(suites, counts) {
  return `<?xml version="1.0" encoding="UTF-8" ?>\n<testsuites name="tests"${values(counts)} time="1.5">\n${suites.join('\n')}\n</testsuites>\n`;
}
const ONE = suite(['passed', 'passed', 'failure', 'skipped']);
const TWO = suite(['passed', 'passed', 'error']);

test('the tests of all suites of a report are added up', () => {
  const result = { passed: 4, failed: 2, skipped: 1 };
  const counts = { tests: 7, failures: 1, errors: 1 };
  assert.deepEqual(countTests(reportOf([ONE, TWO], counts)), result);
  assert.deepEqual(countTests(reportOf([ONE, TWO], { ...counts, skipped: 1 })), result);
});

test('a report of tests that is cut, contradicts itself or lacks a number is refused', () => {
  const right = { tests: 4, failures: 1, errors: 0, skipped: 1 };
  const whole = reportOf([ONE], right);
  assert.deepEqual(countTests(whole), { passed: 2, failed: 1, skipped: 1 });
  const replaced = (from, to) => {
    assert.ok(whole.includes(from));
    return whole.replace(from, to);
  };
  const names = ['tests', 'failures', 'errors', 'skipped'];
  for (const wrong of [
    '',
    'another text',
    '<html></html>',
    ONE,
    '<testsuites/>',
    '<testsuites tests="0" failures="0" errors="0" skipped="0"></testsuites>',
    '<testsuites tests="4" failures="1" errors="0"></testsuites>',
    whole.trim().slice(0, -5),
    replaced('</testsuite>', ''),
    replaced('</testsuite>\n</testsuites>', '</testsuites></testsuite>'),
    `${whole}<testsuites`,
    `${whole}</testsuites>`,
    whole + whole.split('\n').slice(1).join('\n'),
    `text ${whole}`,
    `${whole} text`,
    `${whole}<![CDATA[text]]>`,
    // A suite in a suite would count its tests twice.
    reportOf([suite(['passed']).replace('</testsuite>', `${ONE}</testsuite>`)], {
      ...{ tests: 1, failures: 0, errors: 0, skipped: 0 },
    }),
    replaced('</testsuites>', '<testcase name="a"/></testsuites>'),
    // An outcome or a test in a wrong place, and a text between the suites or the tests.
    replaced('</testsuite>', '<failure/></testsuite>'),
    replaced('</testsuite>', '<system-out><failure/></system-out></testsuite>'),
    replaced('</testsuite>', '<system-out><testcase name="a"/></system-out></testsuite>'),
    replaced('</testcase>', '<system-out><error/></system-out></testcase>'),
    replaced('</testcase>', '<testcase name="b"/></testcase>'),
    replaced('</testsuite>', 'text</testsuite>'),
    replaced('</testsuites>', 'text</testsuites>'),
    // A value that is named twice, in both orders.
    replaced(
      'failures="1" errors="0" skipped="1">',
      'failures="1" failures="0" errors="0" skipped="1">',
    ),
    replaced(
      'failures="1" errors="0" skipped="1">',
      'failures="0" failures="1" errors="0" skipped="1">',
    ),
    // The numbers of the root and of the suite, each alone too small, too large, missing or no number.
    ...names.flatMap((name) =>
      [right[name] + 1, right[name] - 1, 'many'].flatMap((count) => [
        reportOf([ONE], { ...right, [name]: count }),
        reportOf([suite(['passed', 'passed', 'failure', 'skipped'], { [name]: count })], right),
        reportOf([suite(['passed', 'passed', 'failure', 'skipped'], { [name]: count })], {
          ...right,
          [name]: count,
        }),
      ]),
    ),
    ...['tests', 'failures', 'errors'].map((name) =>
      replaced(new RegExp(`${name}="\\d" ?`).exec(whole)[0], ''),
    ),
    ...names.map((name) => reportOf([ONE.replace(new RegExp(` ${name}="\\d"`), '')], right)),
    // One test that failed and was skipped.
    reportOf(
      [
        suite(['passed'])
          .replace('</testcase>', '<failure/><skipped/></testcase>')
          .replace('failures="0"', 'failures="1"')
          .replace('skipped="0"', 'skipped="1"'),
      ],
      { tests: 1, failures: 1, errors: 0, skipped: 1 },
    ),
  ]) {
    assert.throws(() => countTests(wrong), Error, wrong);
  }
});

test('texts of a report that look like its elements are not counted', () => {
  const xml = `<?xml version="1.0"?>
<testsuites tests='1' failures="1" errors="0"><!-- <testsuite tests="9"> --><testsuite name="a > b" tests='1' failures="1" errors="0" skipped="0">
<testcase name="&lt;testsuite&gt;"><failure message="a"><![CDATA[<testsuite tests="9">]]></failure></testcase>
</testsuite></testsuites>
`;
  assert.deepEqual(countTests(xml), { passed: 0, failed: 1, skipped: 0 });
});

test('a coverage that is no share of a hundred or not the share of its lines is refused', () => {
  const lines = { total: 10, covered: 5, skipped: 0, pct: 50 };
  assert.equal(lineCoverage({ total: { lines } }), 50);
  const nearly = { total: 20_000, covered: 19_999, pct: 100 };
  for (const wrong of [
    nearly,
    ...[undefined, null, 'Unknown', -1, 101, Number.NaN, 100, 0, 49.9, 50.1].map((pct) => ({
      pct,
    })),
    ...[undefined, -5, 20, 4, '5'].map((covered) => ({ covered })),
    ...[undefined, 0, 11, '10'].map((total) => ({ total })),
    { covered: 20, pct: 200 },
    { total: 0, covered: 0, pct: 100 },
  ]) {
    assert.throws(
      () => lineCoverage({ total: { lines: { ...lines, ...wrong } } }),
      /The coverage is/,
    );
  }
});

test('the line coverage is taken from the total of the coverage report, with the two decimals it has', () => {
  for (const [covered, total, pct] of [
    [934, 1000, 93.4],
    [2, 3, 66.66],
    [1, 3, 33.33],
    [99_999, 100_000, 99.99],
    [19_999, 20_000, 99.99],
    [2046, 2062, 99.22],
    [7, 7, 100],
  ]) {
    const file = { lines: { total: 2, covered: 1, pct: 50 } };
    assert.equal(lineCoverage({ total: { lines: { total, covered, pct } }, 'a.ts': file }), pct);
  }
});

/** Mutants with these results, each with a number of its own. */
const mutants = (...statuses) => statuses.map((status, id) => ({ id: String(id), status }));

test('a mutant that is written twice or has no number is not counted', () => {
  const [killed, survived] = mutants('Killed', 'Survived');
  for (const wrong of [
    [killed, survived, killed, killed, killed],
    [killed, survived, survived],
    [killed, { ...killed, status: 'Survived' }],
    [{ status: 'Killed' }],
  ]) {
    const report = { files: { 'src/a.ts': { mutants: wrong } } };
    assert.throws(() => countMutants(report), /no number of its own/);
    assert.throws(() => score(report), /no number of its own/);
  }
  // Two files may use the same numbers.
  const same = { files: { a: { mutants: [killed, survived] }, b: { mutants: [killed] } } };
  assert.deepEqual(countMutants(same), { detected: 2, total: 3 });
});

test('a mutant that timed out is detected; one that was ignored or not built is left out', () => {
  const report = {
    files: {
      'src/a.ts': {
        mutants: mutants('Killed', 'Timeout', 'Survived'),
      },
      'src/b.ts': {
        mutants: mutants('NoCoverage', 'Ignored', 'CompileError'),
      },
    },
  };
  assert.deepEqual(countMutants(report), { detected: 2, total: 4 });
});

test('a mutant without a known result is not left out of the score', () => {
  for (const status of [undefined, 'Pending', 'Broken']) {
    const report = { files: { 'src/a.ts': { mutants: mutants('Killed', status) } } };
    assert.throws(() => countMutants(report), /without a known result/);
    assert.throws(() => score(report), /without a known result/);
  }
  const built = mutants('Killed', 'RuntimeError');
  assert.deepEqual(countMutants({ files: { a: { mutants: built } } }), { detected: 1, total: 1 });
});

test('a report of the libraries without one of its numbers is refused', () => {
  const metadata = {
    vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
    dependencies: { total: 5 },
  };
  assert.equal(countVulnerabilities({ metadata }).packages, 5);
  for (const name of ['info', 'low', 'moderate', 'high', 'critical', 'total']) {
    // One vulnerability more than the total, or a total without vulnerabilities.
    const other = { ...metadata.vulnerabilities, [name]: 1 };
    const doubtful = { metadata: { ...metadata, vulnerabilities: other } };
    assert.throws(() => countVulnerabilities(doubtful), /do not make their total/);
    for (const wrong of [undefined, -1, 0.5, '1']) {
      const vulnerabilities = { ...metadata.vulnerabilities, [name]: wrong };
      const audit = { metadata: { ...metadata, vulnerabilities } };
      assert.throws(() => countVulnerabilities(audit), /lacks a number/);
    }
  }
  assert.throws(
    () => countVulnerabilities({ metadata: { ...metadata, dependencies: {} } }),
    /lacks/,
  );
});

test('the vulnerabilities are read by severity', () => {
  const audit = {
    metadata: {
      vulnerabilities: { info: 0, low: 1, moderate: 5, high: 0, critical: 0, total: 6 },
      dependencies: { prod: 60, dev: 700, total: 760 },
    },
  };
  assert.deepEqual(countVulnerabilities(audit), {
    packages: 760,
    critical: 0,
    high: 0,
    moderate: 5,
    low: 1,
  });
});

test('the outcome of a step is written in the words of the summary', () => {
  assert.equal(outcome('success'), 'passed');
  assert.equal(outcome('failure'), 'failed');
  assert.equal(outcome('skipped'), 'not run');
  assert.equal(outcome(undefined), 'not run');
  assert.equal(outcome(''), 'not run');
  assert.equal(outcome('cancelled'), 'cancelled');
  assert.equal(outcome('neutral'), 'unknown');
});

test('the rows are written as a table that GitHub shows on the page of a run', () => {
  assert.equal(
    table([['Component tests', '4 passed, 0 failed, 0 skipped']]),
    '| Check | Result |\n| --- | --- |\n| Component tests | 4 passed, 0 failed, 0 skipped |',
  );
});

const script = fileURLToPath(new URL('./write-summary.mjs', import.meta.url));

test('a failed part of the end-to-end tests is shown also when the joined report has no failures', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'reports/tests'), { recursive: true });
  writeFileSync(
    join(folder, 'reports/tests/junit-e2e.xml'),
    reportOf([suite(['passed', 'passed'])], { tests: 2, failures: 0, errors: 0 }),
  );
  const written = execFileSync(process.execPath, [script, 'e2e'], {
    cwd: folder,
    env: { ...process.env, PARTS: 'failure' },
    encoding: 'utf8',
  });
  assert.match(written, /\| All the parts of the end-to-end tests \| failed \|/);
  assert.match(written, /accessibility check \| 2 passed, 0 failed, 0 skipped \|/);
});

test('a report of a failed npm audit leaves the row of the licences in the table', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'reports/audit'), { recursive: true });
  writeFileSync(
    join(folder, 'reports/audit/audit.json'),
    JSON.stringify({ error: { code: 'ENOAUDIT', summary: 'The registry did not answer.' } }),
  );
  const {
    stdout: written,
    stderr,
    status,
  } = spawnSync(process.execPath, [script, 'libraries'], {
    cwd: folder,
    env: { ...process.env, LICENCES: 'success' },
    encoding: 'utf8',
  });
  // The report is there and says nothing, so the job may not stay green.
  assert.equal(status, 1);
  assert.match(stderr, /^reports\/audit\/audit.json: /);
  assert.match(written, /\| Licences of the libraries \| passed \|/);
  assert.match(written, /\| Known vulnerabilities \| report unreadable \|/);
});

test('the summary of the image tells the build from the check of its answers', () => {
  const written = execFileSync(process.execPath, [script, 'image'], {
    env: { ...process.env, BUILD: 'success', CHECK: 'failure' },
    encoding: 'utf8',
  });
  assert.match(written, /\| Image build \| passed \|/);
  assert.match(written, /\| The site and \/api from the image \| failed \|/);
});

test('a cancelled step of the image is told from one that did not start', () => {
  for (const [BUILD, CHECK, build, check] of [
    ['success', 'cancelled', 'passed', 'cancelled'],
    ['cancelled', 'skipped', 'cancelled', 'not run'],
  ]) {
    const env = { ...process.env, BUILD, CHECK };
    const written = execFileSync(process.execPath, [script, 'image'], { env, encoding: 'utf8' });
    assert.ok(written.includes(`| Image build | ${build} |`));
    assert.ok(written.includes(`| The site and /api from the image | ${check} |`));
  }
});

test('a report that is missing fails the job only when the step that writes it has passed', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const coverage = { total: { lines: { total: 2, covered: 1, pct: 50 } } };
  const files = {
    'reports/tests/junit.xml': reportOf([suite(['passed'])], { tests: 1, failures: 0, errors: 0 }),
    'reports/coverage/coverage-summary.json': JSON.stringify(coverage),
  };
  const rows = { junit: '1 passed, 0 failed, 0 skipped', coverage: '50 %' };
  const run = (part, REPORTED) =>
    spawnSync(process.execPath, [script, part], {
      cwd: folder,
      env: { ...process.env, PARTS: 'success', LICENCES: 'success', REPORTED },
      encoding: 'utf8',
    });
  for (const part of ['tests', 'e2e', 'mutation', 'libraries']) {
    const lost = run(part, 'success');
    assert.equal(lost.status, 1, part);
    assert.match(lost.stderr, /it is missing, though the step that writes it has passed/);
    assert.match(lost.stdout, /\| no report \|/);
    for (const early of ['failure', 'cancelled', 'skipped', '']) {
      const { status, stdout } = run(part, early);
      assert.equal(status, 0, `${part} ${early}`);
      assert.match(stdout, /\| no report \|/);
    }
  }
  // One of two reports is there: its row is written, and the job fails all the same.
  for (const [file, row] of Object.entries({
    'reports/tests/junit.xml': rows.junit,
    'reports/coverage/coverage-summary.json': rows.coverage,
  })) {
    mkdirSync(join(folder, file, '..'), { recursive: true });
    writeFileSync(join(folder, file), files[file]);
    const { status, stdout } = run('tests', 'success');
    assert.equal(status, 1);
    assert.ok(stdout.includes(`| ${row} |`) && stdout.includes('| no report |'));
    rmSync(join(folder, file));
  }
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(folder, file), content);
  }
  assert.equal(run('tests', 'success').status, 0);
});
