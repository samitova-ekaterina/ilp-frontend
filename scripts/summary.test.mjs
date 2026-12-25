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
    // A test ended with one of the two, and the other one is counted.
    ...[
      ['error', { failures: 1, errors: 0 }],
      ['failure', { failures: 0, errors: 1 }],
    ].map(([end, counts]) => reportOf([suite([end], counts)], { tests: 1, skipped: 0, ...counts })),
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
  // A file without lines, such as one with types only, changes nothing; Vitest gives it 0 per cent, other tools 100.
  const empty = [0, 100].map((pct) => ({ lines: { total: 0, covered: 0, pct } }));
  const covering = (all, files = [all]) => ({
    total: { lines: all },
    ...Object.fromEntries([...files.map((one) => ({ lines: one })), ...empty].entries()),
  });
  assert.equal(lineCoverage(covering(lines)), 50);
  const half = { total: 5, covered: 3, pct: 60 };
  assert.equal(lineCoverage(covering(lines, [half, { total: 5, covered: 2, pct: 40 }])), 50);
  for (const files of [[], [half], [half, half], [half, { total: 6, covered: 2, pct: 33.33 }]]) {
    assert.throws(() => lineCoverage(covering(lines, files)), /The coverage is .* its files hold/);
  }
  // The sums are right, and one file is not.
  for (const files of [
    [half, { total: 5, pct: 40 }],
    [half, { total: 5, covered: '2', pct: 40 }],
    [half, { total: 5, covered: 2, pct: 0 }],
    [half, { total: 5, covered: 2 }],
    [
      { total: 5, covered: 10, pct: 200 },
      { total: 5, covered: -5, pct: -100 },
    ],
    [lines, { total: 0, covered: 0, pct: 50 }],
  ]) {
    assert.throws(() => lineCoverage(covering(lines, files)), /of \d contradicts itself/);
  }
  const over = [
    { total: 5, covered: 10, pct: 200 },
    { total: 5, covered: 0, pct: 0 },
  ];
  const whole = { total: 10, covered: 10, pct: 100 };
  assert.throws(() => lineCoverage(covering(whole, over)), /of 0 contradicts itself/);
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
    assert.throws(() => lineCoverage(covering({ ...lines, ...wrong })), /^Error: The coverage /);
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
    const files = { 'a.ts': { lines: { total, covered, pct } } };
    assert.equal(lineCoverage({ total: { lines: { total, covered, pct } }, ...files }), pct);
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

/** The list of npm: one package for each vulnerability. */
const listOf = (counts) =>
  Object.fromEntries(
    Object.entries(counts)
      .filter(([severity]) => severity !== 'total')
      .flatMap(([severity, count]) =>
        Array.from({ length: Number(count) || 0 }, (_, index) => [
          `${severity}-${index}`,
          { severity },
        ]),
      ),
  );

test('a list of the vulnerabilities that is not the one of the numbers is refused', () => {
  const counts = { info: 1, low: 1, moderate: 2, high: 1, critical: 0, total: 5 };
  const metadata = { vulnerabilities: counts, dependencies: { total: 9 } };
  const right = listOf(counts);
  assert.equal(countVulnerabilities({ metadata, vulnerabilities: right }).info, 1);
  for (const wrong of [
    {},
    { ...right, more: { severity: 'low' } },
    { ...right, 'high-0': { severity: 'critical' } },
    { ...right, 'high-0': { severity: 'other' } },
    { ...right, 'high-0': {} },
  ]) {
    assert.throws(
      () => countVulnerabilities({ metadata, vulnerabilities: wrong }),
      /not those of the list/,
    );
  }
  assert.throws(() => countVulnerabilities({ metadata }));
});

test('a report of the libraries without one of its numbers is refused', () => {
  const metadata = {
    vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
    dependencies: { total: 5 },
  };
  assert.equal(countVulnerabilities({ metadata, vulnerabilities: {} }).packages, 5);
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
    vulnerabilities: listOf({ info: 2, low: 1, moderate: 5 }),
    metadata: {
      vulnerabilities: { info: 2, low: 1, moderate: 5, high: 0, critical: 0, total: 8 },
      dependencies: { prod: 60, dev: 700, total: 760 },
    },
  };
  assert.deepEqual(countVulnerabilities(audit), {
    packages: 760,
    critical: 0,
    high: 0,
    moderate: 5,
    low: 1,
    info: 2,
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
  // The numbers are a result only after the comparison with the list of the tests and with the other report.
  for (const [CHECKED, checked, more] of [
    ['success', 'passed', ''],
    ['failure', 'failed', '; not confirmed'],
    ['cancelled', 'cancelled', '; not confirmed'],
    ['', 'not run', '; not confirmed'],
  ]) {
    const written = execFileSync(process.execPath, [script, 'e2e'], {
      cwd: folder,
      env: { ...process.env, PARTS: 'failure', CHECKED },
      encoding: 'utf8',
    });
    assert.match(written, /\| All the parts of the end-to-end tests \| failed \|/);
    assert.ok(written.includes(`check | 2 passed, 0 failed, 0 skipped${more} |`), written);
    assert.ok(written.includes(`the same numbers in both reports | ${checked} |`), written);
  }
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

test('a value that is named twice makes a report unreadable', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const lines = '{"lines":{"total":10,"covered":0,"covered":10,"pct":100}}';
  const mutant = '{"id":"1","status":"Survived","status":"Killed"}';
  const audit = (critical) =>
    `{"vulnerabilities":{},"metadata":{"vulnerabilities":{"info":0,"low":0,"moderate":0,"high":0,${critical},"total":0},"dependencies":{"total":1}}}`;
  const packages = '"packages":{"":{},"node_modules/a":{}}';
  for (const [part, file, text, locked = `{${packages}}`] of [
    ['tests', 'coverage/coverage-summary.json', `{"total":${lines},"a.ts":${lines}}`],
    ['mutation', 'mutation/mutation.json', `{"files":{"a.ts":{"mutants":[${mutant}]}}}`],
    ['libraries', 'audit/audit.json', audit('"critical":1,"critical":0')],
    ['libraries', 'audit/audit.json', audit('"critical":0'), `{"packages":{},${packages}}`],
  ]) {
    mkdirSync(join(folder, 'reports', file, '..'), { recursive: true });
    writeFileSync(join(folder, 'reports', file), text);
    writeFileSync(join(folder, 'package-lock.json'), locked);
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, part], {
      cwd: folder,
      env: { ...process.env, LICENCES: 'failure', REPORTED: 'failure' },
      encoding: 'utf8',
    });
    assert.equal(status, 1, part);
    assert.match(stdout, /\| report unreadable \|/);
    assert.match(stderr, /named twice/);
  }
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
  const lines = { total: 2, covered: 1, pct: 50 };
  const coverage = { total: { lines }, 'a.ts': { lines } };
  const files = {
    'reports/tests/junit.xml': reportOf([suite(['passed'])], { tests: 1, failures: 0, errors: 0 }),
    'reports/coverage/coverage-summary.json': JSON.stringify(coverage),
  };
  const rows = { junit: '1 passed, 0 failed, 0 skipped', coverage: '50 %' };
  const run = (part, REPORTED) =>
    spawnSync(process.execPath, [script, part], {
      cwd: folder,
      env: { ...process.env, PARTS: 'success', LICENCES: REPORTED, REPORTED },
      encoding: 'utf8',
    });
  for (const part of ['tests', 'e2e', 'mutation', 'libraries']) {
    const lost = run(part, 'success');
    assert.equal(lost.status, 1, part);
    assert.match(
      lost.stderr,
      /The steps have passed, but these files are missing or empty: reports\//,
    );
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
  writeFileSync(join(folder, 'reports/coverage/index.html'), 'page');
  assert.equal(run('tests', 'success').status, 0);
});

test('a page or a list to read that is missing or empty fails the job after a success, and is named', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const put = (file, content) => {
    mkdirSync(join(folder, file, '..'), { recursive: true });
    writeFileSync(join(folder, file), content);
  };
  const lines = { total: 2, covered: 1, pct: 50 };
  const junit = reportOf([suite(['passed'])], { tests: 1, failures: 0, errors: 0 });
  put('reports/tests/junit.xml', junit);
  put('reports/tests/junit-e2e.xml', junit);
  put(
    'reports/coverage/coverage-summary.json',
    JSON.stringify({ total: { lines }, 'a.ts': { lines } }),
  );
  put(
    'reports/mutation/mutation.json',
    '{"files":{"a.ts":{"mutants":[{"id":"1-0","status":"Killed"},{"id":"2-0","status":"Killed"}]}}}',
  );
  put('package-lock.json', '{"packages":{"":{},"node_modules/a":{}}}');
  const none = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 };
  put(
    'reports/audit/audit.json',
    JSON.stringify({
      vulnerabilities: {},
      metadata: { vulnerabilities: none, dependencies: { total: 1 } },
    }),
  );
  const pages = {
    tests: ['reports/coverage/index.html'],
    e2e: ['reports/e2e/index.html'],
    mutation: ['1.json', '1.html', '2.json', '2.html'].map((end) => `reports/mutation/part-${end}`),
    libraries: ['reports/licences/licences.csv'],
  };
  const run = (part, step) =>
    spawnSync(process.execPath, [script, part], {
      cwd: folder,
      env: { ...process.env, PARTS: 'success', LICENCES: step, REPORTED: step },
      encoding: 'utf8',
    });
  Object.values(pages)
    .flat()
    .forEach((page) => put(page, 'text'));
  for (const [part, files] of Object.entries(pages)) {
    const right = run(part, 'success');
    assert.equal(right.status, 0, right.stderr);
    assert.doesNotMatch(right.stdout, /missing or empty/);
    for (const file of files) {
      const at = join(folder, file);
      const remove = () => rmSync(at, { recursive: true });
      for (const spoil of [remove, () => put(file, ''), () => (remove(), mkdirSync(at))]) {
        spoil();
        const { status, stdout, stderr } = run(part, 'success');
        assert.equal(status, 1, file);
        assert.ok(stdout.includes(`| Reports that are missing or empty | ${file} |`), stdout);
        assert.ok(stderr.includes(file));
        assert.equal(run(part, 'failure').status, 0);
      }
      rmSync(join(folder, file), { recursive: true });
      put(file, 'text');
    }
  }
  // Both files of a part are lost together.
  for (const number of [1, 2]) {
    const both = ['json', 'html'].map((form) => `reports/mutation/part-${number}.${form}`);
    both.forEach((file) => rmSync(join(folder, file)));
    const { status, stdout } = run('mutation', 'success');
    assert.equal(status, 1);
    assert.ok(stdout.includes(`| Reports that are missing or empty | ${both.join(', ')} |`));
    both.forEach((file) => put(file, 'text'));
  }
  // The joined report has a change of no part, and npm checked other packages than the project has.
  put(
    'reports/mutation/mutation.json',
    '{"files":{"a.ts":{"mutants":[{"id":"1","status":"Killed"}]}}}',
  );
  const strange = run('mutation', 'success');
  assert.deepEqual([strange.status, /belongs to no part/.test(strange.stderr)], [1, true]);
  for (const packages of ['{"":{}}', '{"":{},"node_modules/a":{},"node_modules/b":{}}']) {
    put('package-lock.json', `{"packages":${packages}}`);
    const other = run('libraries', 'success');
    assert.deepEqual([other.status, /package-lock.json names/.test(other.stderr)], [1, true]);
    assert.match(other.stdout, /\| Known vulnerabilities \| report unreadable \|/);
  }
});

test('the row of the vulnerabilities names every level, also the lowest one', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'reports/audit'), { recursive: true });
  const levels = { info: 1, low: 2, moderate: 3, high: 4, critical: 5 };
  const names = Object.entries(levels).flatMap(([severity, count]) =>
    Array.from({ length: count }, (_, at) => [`${severity}-${at}`, { severity }]),
  );
  const packages = Object.fromEntries(names.map(([name]) => [`node_modules/${name}`, {}]));
  writeFileSync(
    join(folder, 'package-lock.json'),
    JSON.stringify({ packages: { '': {}, ...packages } }),
  );
  writeFileSync(
    join(folder, 'reports/audit/audit.json'),
    JSON.stringify({
      vulnerabilities: Object.fromEntries(names),
      metadata: { vulnerabilities: { ...levels, total: 15 }, dependencies: { total: 15 } },
    }),
  );
  const { stdout } = spawnSync(process.execPath, [script, 'libraries'], {
    cwd: folder,
    env: { ...process.env, LICENCES: 'failure', REPORTED: 'failure' },
    encoding: 'utf8',
  });
  assert.match(stdout, /\| 15 packages checked: 5 critical, 4 high, 3 moderate, 2 low, 1 info \|/);
});
