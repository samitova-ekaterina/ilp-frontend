import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { countEach, countOutcomes, unlike } from './e2e-parts.mjs';

// A report as Playwright writes it: the first suite is the file, the suites inside are the groups of tests.
const spec = (title, ...projects) => ({
  file: 'menu.spec.ts',
  title,
  tests: projects.map((projectName) => ({ projectName, status: 'expected' })),
});
const report = (single, grouped) => ({
  suites: [
    {
      title: 'menu.spec.ts',
      file: 'menu.spec.ts',
      specs: single,
      suites: [{ title: 'a guest', specs: grouped, suites: [{ title: 'on a phone', specs: [] }] }],
    },
  ],
});
const OPENS = spec('opens the page', 'phone', 'computer');
const CHANGES = spec('changes the language', 'phone', 'computer');
const listed = countEach(report([OPENS, CHANGES], [OPENS]));

test('a test is known by its browser and window size, its file, its groups and its name', () => {
  assert.deepEqual(
    [...listed],
    [
      ['["phone","menu.spec.ts","menu.spec.ts",[],"opens the page"]', 1],
      ['["computer","menu.spec.ts","menu.spec.ts",[],"opens the page"]', 1],
      ['["phone","menu.spec.ts","menu.spec.ts",[],"changes the language"]', 1],
      ['["computer","menu.spec.ts","menu.spec.ts",[],"changes the language"]', 1],
      ['["phone","menu.spec.ts","menu.spec.ts",["a guest"],"opens the page"]', 1],
      ['["computer","menu.spec.ts","menu.spec.ts",["a guest"],"opens the page"]', 1],
    ],
  );
});

test('a run with every test once has no differences, a skipped test included', () => {
  const skipped = structuredClone(CHANGES);
  skipped.tests[0].status = 'skipped';
  assert.deepEqual(unlike(listed, countEach(report([skipped, OPENS], [OPENS]))), []);
});

test('one test run twice in place of another names both, although the number of the tests is right', () => {
  const run = report(
    [OPENS, spec('changes the language', 'computer'), spec('opens the page', 'phone')],
    [OPENS],
  );
  assert.deepEqual(unlike(listed, countEach(run)), [
    '["phone","menu.spec.ts","menu.spec.ts",[],"opens the page"]: 1 expected, 2 reported',
    '["phone","menu.spec.ts","menu.spec.ts",[],"changes the language"]: 1 expected, 0 reported',
  ]);
});

test('a test of another group and a test that nobody expects are differences', () => {
  const run = report([OPENS, CHANGES, OPENS, spec('is new', 'phone')], []);
  assert.deepEqual(unlike(listed, countEach(run)), [
    '["phone","menu.spec.ts","menu.spec.ts",[],"opens the page"]: 1 expected, 2 reported',
    '["computer","menu.spec.ts","menu.spec.ts",[],"opens the page"]: 1 expected, 2 reported',
    '["phone","menu.spec.ts","menu.spec.ts",["a guest"],"opens the page"]: 1 expected, 0 reported',
    '["computer","menu.spec.ts","menu.spec.ts",["a guest"],"opens the page"]: 1 expected, 0 reported',
    '["phone","menu.spec.ts","menu.spec.ts",[],"is new"]: 0 expected, 1 reported',
  ]);
});

// In each pair the names look alike, and only the place of the test tells them apart.
const inFile = (file, specs, suites = []) => ({ title: file, file, specs, suites });
const PAIRS = {
  'a name with the look of a group': [
    inFile('menu.spec.ts', [spec('a guest > opens', 'phone')]),
    inFile('menu.spec.ts', [], [{ title: 'a guest', specs: [spec('opens', 'phone')] }]),
  ],
  'groups that differ only in where one ends': [
    inFile('menu.spec.ts', [], [{ title: 'a","b', specs: [spec('opens', 'phone')] }]),
    inFile(
      'menu.spec.ts',
      [],
      [{ title: 'a', suites: [{ title: 'b', specs: [spec('opens', 'phone')] }] }],
    ),
  ],
  'one test that two files take from a third': [
    inFile('menu.spec.ts', [{ ...spec('opens', 'phone'), file: 'app.ts' }]),
    inFile('sign-in.spec.ts', [{ ...spec('opens', 'phone'), file: 'app.ts' }]),
  ],
};
for (const [what, [first, second]] of Object.entries(PAIRS)) {
  test(`one of two tests run twice in place of the other is seen: ${what}`, () => {
    const both = countEach({ suites: [first, second] });
    assert.equal(both.size, 2);
    const differences = unlike(both, countEach({ suites: [first, first] }));
    assert.equal(differences.length, 2);
    assert.match(differences[0], /: 1 expected, 2 reported$/);
    assert.match(differences[1], /: 1 expected, 0 reported$/);
  });
}

test('the script tells the number of the tests, and fails on a lost test and on an empty list', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'e2e-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const script = fileURLToPath(new URL('./check-e2e.mjs', import.meta.url));
  const junitOf = (tests, failures = 0, skipped = 0) => {
    const cases = Array.from({ length: tests }, (_, index) => {
      const end = index < failures ? '<failure/>' : index < failures + skipped ? '<skipped/>' : '';
      return `<testcase name="a">${end}</testcase>`;
    });
    const counts = `tests="${tests}" failures="${failures}" errors="0" skipped="${skipped}"`;
    return `<testsuites ${counts}><testsuite name="a" ${counts}>${cases.join('')}</testsuite></testsuites>`;
  };
  const run = (list, result, junit = junitOf(6)) => {
    const text = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
    writeFileSync(join(folder, 'list.json'), text(list));
    writeFileSync(join(folder, 'run.json'), text(result));
    writeFileSync(join(folder, 'junit.xml'), junit);
    return spawnSync(process.execPath, [script, 'list.json', 'run.json', 'junit.xml'], {
      cwd: folder,
      encoding: 'utf8',
    });
  };
  const whole = report([OPENS, CHANGES], [OPENS]);
  const passed = run(whole, whole);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /All 6 end-to-end tests are in the report/);
  const partial = run(whole, report([OPENS], [OPENS]));
  assert.equal(partial.status, 1);
  assert.match(partial.stderr, /"changes the language"\]: 1 expected, 0 reported/);
  const empty = run({ suites: [] }, { suites: [] });
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /The list of the end-to-end tests is empty/);
  // The summary is made from the JUnit report, so it must tell the same as the list of the tests.
  for (const junit of [junitOf(5), junitOf(7), junitOf(6, 1), junitOf(6, 0, 1)]) {
    const other = run(whole, whole, junit);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /The two reports of the run differ/);
  }
  // The value that is lost is the wrong one, so without a refusal the script would pass.
  const twice = JSON.stringify(whole).replace('{', '{"suites":[],');
  for (const { status, stderr } of [run(twice, whole), run(whole, twice)]) {
    assert.equal(status, 1);
    assert.match(stderr, /named twice: suites/);
  }
});

test('the outcomes of the tests are counted in the words of the summary', () => {
  const ended = (...statuses) => ({
    ...OPENS,
    tests: statuses.map((status) => ({ projectName: 'phone', status })),
  });
  const result = report([ended('expected', 'flaky'), ended('skipped')], [ended('unexpected')]);
  assert.deepEqual(countOutcomes(result), { passed: 2, failed: 1, skipped: 1 });
  for (const status of [undefined, 'passed']) {
    assert.throws(() => countOutcomes(report([ended(status)], [])), /ended with an unknown word/);
  }
});
