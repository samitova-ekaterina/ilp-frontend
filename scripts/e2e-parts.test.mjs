import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { listedTests, reportedTests, unlike } from './e2e-parts.mjs';

const spec = (file, ...projects) => ({
  file,
  tests: projects.map((projectName) => ({ projectName })),
});
const list = {
  suites: [
    {
      specs: [spec('a.spec.ts', 'phone', 'computer')],
      suites: [{ specs: [spec('a.spec.ts', 'phone')] }],
    },
    { specs: [spec('b.spec.ts', 'phone')] },
  ],
};
const suite = (name, hostname, tests) =>
  `<testsuite name="${name}" timestamp="2026" hostname="${hostname}" tests="${tests}" failures="0">`;
const report = [
  suite('a.spec.ts', 'phone', 2),
  suite('a.spec.ts', 'computer', 1),
  suite('b.spec.ts', 'phone', 1),
];

test('the listed tests are counted by file, browser and window size, the grouped ones too', () => {
  assert.deepEqual(
    [...listedTests(list)],
    [
      ['phone, a.spec.ts', 2],
      ['computer, a.spec.ts', 1],
      ['phone, b.spec.ts', 1],
    ],
  );
});

test('an empty list is a mistake', () => {
  assert.throws(() => listedTests({ suites: [] }), /The list of the end-to-end tests is empty/);
});

test('the suites of one file from two parts are counted together', () => {
  const xml = suite('a.spec.ts', 'phone', 3) + suite('a.spec.ts', 'phone', 4);
  assert.deepEqual([...reportedTests(xml)], [['phone, a.spec.ts', 7]]);
});

test('a report with every test once has no differences', () => {
  assert.deepEqual(unlike(listedTests(list), reportedTests(report.join(''))), []);
});

test('lost, repeated and unexpected tests are named', () => {
  const xml = [
    report[0].replace('tests="2"', 'tests="3"'),
    report[1],
    suite('c.spec.ts', 'phone', 1),
  ];
  assert.deepEqual(unlike(listedTests(list), reportedTests(xml.join(''))), [
    'phone, a.spec.ts: 2 expected, 3 reported',
    'phone, b.spec.ts: 1 expected, 0 reported',
    'phone, c.spec.ts: 0 expected, 1 reported',
  ]);
});

test('the script fails when a part is missing and tells the number of the tests when none is', () => {
  const folder = mkdtempSync(join(tmpdir(), 'e2e-'));
  const script = fileURLToPath(new URL('./check-e2e.mjs', import.meta.url));
  const run = (suites) => {
    writeFileSync(join(folder, 'reports/tests/junit-e2e.xml'), suites.join('\n'));
    return spawnSync(process.execPath, [script, 'list.json'], { cwd: folder, encoding: 'utf8' });
  };
  mkdirSync(join(folder, 'reports/tests'), { recursive: true });
  writeFileSync(join(folder, 'list.json'), JSON.stringify(list));
  const whole = run(report);
  assert.equal(whole.status, 0, whole.stderr);
  assert.match(whole.stdout, /All 4 end-to-end tests are in the report/);
  const partial = run(report.slice(1));
  assert.equal(partial.status, 1);
  assert.match(partial.stderr, /phone, a\.spec\.ts: 2 expected, 0 reported/);
  rmSync(folder, { recursive: true });
});
