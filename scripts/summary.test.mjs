import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('the tests of all suites of a report are added up', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="7" failures="1" errors="0" time="1.5">
    <testsuite name="a.test.tsx" timestamp="2026-12-08T00:00:00.000Z" hostname="runner" tests="4" failures="1" errors="0" skipped="1" time="0.5">
        <testcase classname="a.test.tsx" name="shows the page" time="0.1"></testcase>
    </testsuite>
    <testsuite name="b.test.ts" tests="3" failures="0" errors="1" skipped="0" time="1">
    </testsuite>
</testsuites>`;
  assert.deepEqual(countTests(xml), { passed: 4, failed: 2, skipped: 1 });
});

test('a report without suites has no tests', () => {
  assert.deepEqual(countTests('<testsuites tests="0"></testsuites>'), {
    passed: 0,
    failed: 0,
    skipped: 0,
  });
});

test('a report of tests that is cut, contradicts itself or lacks a number is refused', () => {
  const suite = (attributes) => `<testsuites><testsuite ${attributes}/></testsuites>`;
  const right = 'tests="4" failures="1" errors="0" skipped="1"';
  assert.deepEqual(countTests(suite(right)), { passed: 2, failed: 1, skipped: 1 });
  for (const wrong of [
    '',
    'another text',
    '<html></html>',
    `<testsuites><testsuite ${right}>`,
    `<testsuites><testsuite ${right}/>`,
    `<testsuites><testsuite ${right}></testsuites></testsuite>`,
    `${suite(right)}<testsuites`,
    suite(right) + suite(right),
    suite('tests="2" failures="3" errors="0" skipped="0"'),
    `<testsuites tests="16" failures="3"></testsuites>`,
    `<testsuites tests="5"><testsuite ${right}/></testsuites>`,
    suite('tests="-1" failures="0" errors="0" skipped="0"'),
    suite('tests="many" failures="0" errors="0" skipped="0"'),
    ...['tests', 'failures', 'errors', 'skipped'].map((name) =>
      suite(right.replace(new RegExp(`${name}="\\d"`), '')),
    ),
  ]) {
    assert.throws(() => countTests(wrong), Error, wrong);
  }
});

test('texts of a report that look like its elements are not counted', () => {
  const xml = `<?xml version="1.0"?>
<testsuites><!-- <testsuite tests="9"> --><testsuite name="a > b" tests='1' failures="1" errors="0" skipped="0">
<testcase name="&lt;testsuite&gt;"><failure message="a"><![CDATA[<testsuite tests="9">]]></failure></testcase>
</testsuite></testsuites>
`;
  assert.deepEqual(countTests(xml), { passed: 0, failed: 1, skipped: 0 });
});

test('a coverage that is no share of a hundred is refused', () => {
  for (const pct of [undefined, null, 'Unknown', -1, 101, Number.NaN]) {
    assert.throws(() => lineCoverage({ total: { lines: { pct } } }), /The coverage is/);
  }
});

test('the line coverage is taken from the total of the coverage report', () => {
  assert.equal(
    lineCoverage({ total: { lines: { pct: 93.4 } }, 'src/a.ts': { lines: { pct: 50 } } }),
    93.4,
  );
});

test('a mutant that timed out is detected; one that was ignored or not built is left out', () => {
  const report = {
    files: {
      'src/a.ts': {
        mutants: [{ status: 'Killed' }, { status: 'Timeout' }, { status: 'Survived' }],
      },
      'src/b.ts': {
        mutants: [{ status: 'NoCoverage' }, { status: 'Ignored' }, { status: 'CompileError' }],
      },
    },
  };
  assert.deepEqual(countMutants(report), { detected: 2, total: 4 });
});

test('a mutant without a known result is not left out of the score', () => {
  for (const status of [undefined, 'Pending', 'Broken']) {
    const report = { files: { 'src/a.ts': { mutants: [{ status: 'Killed' }, { status }] } } };
    assert.throws(() => countMutants(report), /without a known result/);
    assert.throws(() => score(report), /without a known result/);
  }
  const built = [{ status: 'Killed' }, { status: 'RuntimeError' }];
  assert.deepEqual(countMutants({ files: { a: { mutants: built } } }), { detected: 1, total: 1 });
});

test('a report of the libraries without one of its numbers is refused', () => {
  const metadata = {
    vulnerabilities: { low: 0, moderate: 0, high: 0, critical: 0 },
    dependencies: { total: 5 },
  };
  assert.equal(countVulnerabilities({ metadata }).packages, 5);
  for (const name of ['low', 'moderate', 'high', 'critical']) {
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

test('a failed part of the end-to-end tests is shown also when the joined report has no failures', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'reports/tests'), { recursive: true });
  writeFileSync(
    join(folder, 'reports/tests/junit-e2e.xml'),
    '<testsuites><testsuite name="a" tests="4" failures="0" errors="0" skipped="0"/></testsuites>',
  );
  const script = fileURLToPath(new URL('./write-summary.mjs', import.meta.url));
  const written = execFileSync(process.execPath, [script, 'e2e'], {
    cwd: folder,
    env: { ...process.env, PARTS: 'failure' },
    encoding: 'utf8',
  });
  assert.match(written, /\| All the parts of the end-to-end tests \| failed \|/);
  assert.match(written, /accessibility check \| 4 passed, 0 failed, 0 skipped \|/);
});

test('a report of a failed npm audit leaves the row of the licences in the table', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'summary-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'reports/audit'), { recursive: true });
  writeFileSync(
    join(folder, 'reports/audit/audit.json'),
    JSON.stringify({ error: { code: 'ENOAUDIT', summary: 'The registry did not answer.' } }),
  );
  const script = fileURLToPath(new URL('./write-summary.mjs', import.meta.url));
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
  const script = fileURLToPath(new URL('./write-summary.mjs', import.meta.url));
  const written = execFileSync(process.execPath, [script, 'image'], {
    env: { ...process.env, BUILD: 'success', CHECK: 'failure' },
    encoding: 'utf8',
  });
  assert.match(written, /\| Image build \| passed \|/);
  assert.match(written, /\| The site and \/api from the image \| failed \|/);
});

test('a cancelled step of the image is told from one that did not start', () => {
  const script = fileURLToPath(new URL('./write-summary.mjs', import.meta.url));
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

test('the report and the outcome of the check of the libraries come from one question', () => {
  const workflow = readFileSync(
    fileURLToPath(new URL('../.github/workflows/checks.yml', import.meta.url)),
    'utf8',
  ).replaceAll('\r\n', '\n');
  const step = /- name: Check all packages for known vulnerabilities\n[^]*?\n {6}- name:/.exec(
    workflow,
  )[0];
  const commands = step.split('run: |\n')[1].split('\n').slice(0, -1);
  assert.deepEqual(
    commands.map((line) => line.trim()),
    [
      'mkdir -p reports/audit',
      'npm run --silent libraries:audit -- --json > reports/audit/audit.json || { cat reports/audit/audit.json; exit 1; }',
    ],
  );
});
