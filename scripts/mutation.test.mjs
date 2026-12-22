import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { joinReports, partSettings, reaches, score, shareOut } from './mutation.mjs';

const scripts = dirname(fileURLToPath(import.meta.url));
const lengths = { 'a.ts': 90, 'b.ts': 50, 'c.ts': 40, 'd.ts': 10 };
const folders = [];
let folder;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'mutation-'));
  folders.push(folder);
});

after(() => folders.forEach((name) => rmSync(name, { recursive: true })));

function put(name, content) {
  mkdirSync(dirname(join(folder, name)), { recursive: true });
  writeFileSync(join(folder, name), content);
}

function run(script, ...args) {
  return spawnSync(process.execPath, [join(scripts, script), ...args], {
    cwd: folder,
    encoding: 'utf8',
  });
}

function whole(...mutate) {
  return { mutate, thresholds: { high: 90, low: 80, break: 80 } };
}

function report(files, tests = ['0']) {
  return {
    schemaVersion: '2',
    config: { mutate: Object.keys(files) },
    thresholds: { high: 90, low: 80, break: null },
    files: Object.fromEntries(
      Object.entries(files).map(([name, statuses]) => [
        name,
        {
          source: name,
          mutants: statuses.map((status, index) => ({
            id: String(index),
            location: { start: { line: index + 1, column: 1 } },
            mutatorName: 'BooleanLiteral',
            status,
            coveredBy: tests,
            killedBy: [tests[0]],
          })),
        },
      ]),
    ),
    testFiles: { 'a.test.ts': { tests: tests.map((id) => ({ id, name: `test ${id}` })) } },
  };
}

test('the files are shared out so that the lengths of the parts are close', () => {
  const shares = shareOut(Object.keys(lengths), (file) => lengths[file], 2);
  assert.deepEqual(shares, [
    ['a.ts', 'd.ts'],
    ['b.ts', 'c.ts'],
  ]);
});

test('the order of the files in the settings does not change the parts', () => {
  const lengthOf = () => 10;
  assert.deepEqual(
    shareOut(['c.ts', 'a.ts', 'b.ts'], lengthOf, 2),
    shareOut(['b.ts', 'c.ts', 'a.ts'], lengthOf, 2),
  );
});

test('fewer files than parts is a mistake', () => {
  assert.throws(() => shareOut(['a.ts'], () => 10, 2), /Too few files for 2 parts: 1/);
});

test('a part keeps the settings, takes its own files and leaves the threshold to the join', () => {
  const settings = {
    testRunner: 'vitest',
    mutate: ['a.ts', 'b.ts'],
    jsonReporter: { fileName: 'reports/mutation/mutation.json' },
    thresholds: { high: 90, low: 80, break: 80 },
  };
  const part = partSettings(settings, ['b.ts'], 2);
  assert.equal(part.testRunner, 'vitest');
  assert.deepEqual(part.mutate, ['b.ts']);
  assert.deepEqual(part.reporters, ['clear-text', 'progress', 'html', 'json']);
  assert.equal(part.jsonReporter.fileName, 'reports/mutation/part-2.json');
  assert.equal(part.htmlReporter.fileName, 'reports/mutation/part-2.html');
  assert.deepEqual(part.thresholds, { high: 90, low: 80, break: null });
});

test('the joined report holds the mutants of every part', () => {
  const joined = joinReports(
    [report({ 'a.ts': ['Killed', 'Survived'] }), report({ 'b.ts': ['Timeout'] })],
    whole('a.ts', 'b.ts'),
  );
  const statuses = Object.values(joined.files).map((file) => file.mutants.map((m) => m.status));
  assert.deepEqual(statuses, [['Killed', 'Survived'], ['Timeout']]);
  assert.equal(joined.schemaVersion, '2');
  assert.deepEqual(joined.config, whole('a.ts', 'b.ts'));
  assert.equal(joined.thresholds.break, 80);
});

test('a file and a mutant keep all that Stryker wrote about them; the number of a mutant is its own', () => {
  const joined = joinReports(
    [report({ 'a.ts': ['Killed'] }), report({ 'b.ts': ['Survived'] })],
    whole('a.ts', 'b.ts'),
  );
  assert.equal(joined.files['b.ts'].source, 'b.ts');
  assert.deepEqual(joined.files['b.ts'].mutants, [
    {
      id: '2-0',
      location: { start: { line: 1, column: 1 } },
      mutatorName: 'BooleanLiteral',
      status: 'Survived',
      coveredBy: ['2-0'],
      killedBy: ['2-0'],
    },
  ]);
  assert.equal(joined.files['a.ts'].mutants[0].id, '1-0');
});

test('a test keeps its own number after the join, although each part numbers the tests anew', () => {
  const joined = joinReports(
    [report({ 'a.ts': ['Killed'] }, ['0', '1']), report({ 'b.ts': ['Killed'] }, ['0'])],
    whole('a.ts', 'b.ts'),
  );
  assert.deepEqual(
    joined.testFiles['a.test.ts'].tests.map((t) => [t.id, t.name]),
    [
      ['1-0', 'test 0'],
      ['1-1', 'test 1'],
      ['2-0', 'test 0'],
    ],
  );
  assert.deepEqual(joined.files['a.ts'].mutants[0].coveredBy, ['1-0', '1-1']);
  assert.deepEqual(joined.files['b.ts'].mutants[0].killedBy, ['2-0']);
});

test('a mutant that no test covers stays without tests', () => {
  const part = report({ 'a.ts': ['NoCoverage'] });
  part.files['a.ts'].mutants = [{ id: '0', status: 'NoCoverage' }];
  const { mutants } = joinReports([part], whole('a.ts')).files['a.ts'];
  assert.deepEqual(mutants, [{ id: '1-0', status: 'NoCoverage' }]);
});

test('a file that is missing, checked twice or not in the settings fails the join by its name', () => {
  const a = report({ 'a.ts': ['Killed'] });
  assert.throws(
    () => joinReports([a], whole('a.ts', 'b.ts')),
    /nothing to change: b\.ts; twice: none/,
  );
  assert.throws(() => joinReports([a, a], whole('a.ts')), /nothing to change: none; twice: a\.ts/);
  assert.throws(() => joinReports([a], whole()), /not expected: a\.ts/);
  assert.throws(() => joinReports([], whole('a.ts')), /nothing to change: a\.ts/);
});

test('the score is the share of the detected mutants; without mutants it is 0', () => {
  assert.equal(score(report({ 'a.ts': ['Killed', 'Timeout', 'Survived', 'NoCoverage'] })), 50);
  assert.equal(score(report({ 'a.ts': ['Ignored'] })), 0);
});

test('a score at the threshold passes; one below it or a missing threshold does not', () => {
  assert.equal(reaches(80, 80), true);
  assert.equal(reaches(79.99, 80), false);
  assert.equal(reaches(100, null), false);
  assert.equal(reaches(100, undefined), false);
});

test('the parts written for the real settings hold every file once and keep the settings', () => {
  const settings = readFileSync(join(scripts, '..', 'stryker.config.json'), 'utf8');
  const { mutate, ...others } = JSON.parse(settings);
  put('stryker.config.json', settings);
  mutate.forEach((file) => put(file, 'x'));
  const chosen = [1, 2, 3, 4, 5, 6].flatMap((part) => {
    assert.equal(run('mutation-part.mjs', String(part), '6').status, 0);
    const written = JSON.parse(readFileSync(join(folder, 'reports/stryker-part.json'), 'utf8'));
    assert.deepEqual(written, partSettings(others, written.mutate, part));
    return written.mutate;
  });
  assert.deepEqual(chosen.sort(), mutate.sort());
});

test('the script shares the files out by their length', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts', 'b.ts', 'c.ts'] }));
  put('a.ts', 'x');
  put('b.ts', 'x');
  put('c.ts', 'xxxxx');
  assert.match(run('mutation-part.mjs', '1', '2').stdout, /Part 1 of 2:\nc\.ts\n$/);
  assert.match(run('mutation-part.mjs', '2', '2').stdout, /Part 2 of 2:\na\.ts\nb\.ts\n$/);
});

test('a part out of range, a number that is missing and a pattern in the settings stop the script', () => {
  put('a.ts', 'x');
  put('b.ts', 'x');
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts', 'b.ts'] }));
  for (const args of [['0', '2'], ['3', '2'], ['1'], []]) {
    assert.match(run('mutation-part.mjs', ...args).stderr, /The number of the part/);
  }
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts', 'src/*.ts'] }));
  assert.match(run('mutation-part.mjs', '1', '2').stderr, /ENOENT.*src\/\*\.ts/);
});

test('the join writes one report and follows the threshold for all the files together', () => {
  const settings = (least) =>
    put(
      'stryker.config.json',
      JSON.stringify({ mutate: ['a.ts', 'b.ts'], thresholds: { break: least } }),
    );
  // The second part alone is below the threshold, and both together are not.
  put('reports/mutation/part-1.json', JSON.stringify(report({ 'a.ts': Array(4).fill('Killed') })));
  put('reports/mutation/part-2.json', JSON.stringify(report({ 'b.ts': ['Survived'] })));
  // The page of a part lies next to its report and is not read.
  put('reports/mutation/part-1.html', '<html></html>');
  settings(80);
  const passed = run('join-mutation.mjs');
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /noticed 80\.00 % of the changes; at least 80 % is expected/);
  settings(81);
  // The joined report of the first run lies in the same folder and is not taken for a part.
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /at least 81 % is expected/);
  const joined = JSON.parse(readFileSync(join(folder, 'reports/mutation/mutation.json'), 'utf8'));
  assert.deepEqual(Object.keys(joined.files), ['a.ts', 'b.ts']);
});

test('the join without any report fails and names the files', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /nothing to change: a\.ts/);
});
