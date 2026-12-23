import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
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
  const written = execFileSync(process.execPath, [script, 'libraries'], {
    cwd: folder,
    env: { ...process.env, LICENCES: 'success' },
    encoding: 'utf8',
  });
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
