import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// The tests of the part: the number in the part, the name and the line.
const ONE_TEST = [['0', 'shows the page', 3]];

function report(files, tests = ONE_TEST) {
  const numbers = tests.map(([id]) => id);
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
            coveredBy: numbers,
            killedBy: [numbers[0]],
          })),
        },
      ]),
    ),
    testFiles: {
      'a.test.ts': {
        source: 'the tests',
        tests: tests.map(([id, name, line]) => ({ id, name, location: { start: { line } } })),
      },
    },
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

test('the tests of the changed file run first and the others after them in the usual order; the other settings are those of the component tests', async () => {
  const { vitest } = JSON.parse(readFileSync(join(scripts, '..', 'stryker.config.json'), 'utf8'));
  assert.deepEqual(vitest, { configFile: 'vitest.mutation.config.ts' });
  const { default: config } = await import('../vitest.mutation.config.ts');
  const { default: usual } = await import('../vite.config.ts');
  const { sequence, ...rest } = config.test;
  assert.deepEqual(rest, usual.test);
  // The usual order: the longest first.
  const durations = {
    'src/a.test.ts': 4,
    'src/page.test.tsx': 3,
    'src/b.test.ts': 2,
    'b.test.ts': 1,
  };
  const project = { name: '', config: { isolate: true, sequence: { groupOrder: 0 } } };
  const files = Object.keys(durations).map((name) => ({ moduleId: `/work/${name}`, project }));
  const order = async (related) => {
    const cache = {
      getTestSpecificationResult: ({ moduleId }) => ({
        failed: false,
        duration: durations[moduleId.slice('/work/'.length)],
      }),
    };
    const sequencer = new sequence.sequencer({ config: { related }, cache });
    const sorted = await sequencer.sort(files.toReversed());
    return sorted.map(({ moduleId }) => moduleId.slice('/work/'.length)).join(' ');
  };
  const all = 'src/a.test.ts src/page.test.tsx src/b.test.ts b.test.ts';
  assert.equal(
    await order(['/work/src/b.ts']),
    'src/b.test.ts src/a.test.ts src/page.test.tsx b.test.ts',
  );
  assert.equal(
    await order(['/work/src/page.tsx']),
    'src/page.test.tsx src/a.test.ts src/b.test.ts b.test.ts',
  );
  // A file without tests of its own, all the files of the first run and no name at all.
  assert.equal(await order(['/work/src/other.ts']), all);
  assert.equal(await order(files.map(({ moduleId }) => moduleId.replace('.test', ''))), all);
  assert.equal(await order(undefined), all);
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
      coveredBy: ['0'],
      killedBy: ['0'],
    },
  ]);
  assert.equal(joined.files['a.ts'].mutants[0].id, '1-0');
});

test('a test of two parts is one test of the whole, whatever its number in each part is', () => {
  const joined = joinReports(
    [
      report({ 'a.ts': ['Killed'] }, [
        ['0', 'shows the page', 3],
        ['1', 'hides the page', 8],
      ]),
      report({ 'b.ts': ['Killed'] }, [
        ['0', 'hides the page', 8],
        ['1', 'shows the page', 3],
      ]),
    ],
    whole('a.ts', 'b.ts'),
  );
  const { source, tests } = joined.testFiles['a.test.ts'];
  assert.equal(source, 'the tests');
  assert.deepEqual(tests, [
    { id: '0', name: 'shows the page', location: { start: { line: 3 } } },
    { id: '1', name: 'hides the page', location: { start: { line: 8 } } },
  ]);
  assert.deepEqual(joined.files['a.ts'].mutants[0].coveredBy, ['0', '1']);
  assert.deepEqual(joined.files['b.ts'].mutants[0].coveredBy, ['1', '0']);
  assert.deepEqual(joined.files['b.ts'].mutants[0].killedBy, ['1']);
});

test('tests that differ in the name, in its capital letters, in the line or only in the order stay apart', () => {
  const rows = [
    ['0', 'sends GET', 5],
    ['1', 'sends get', 5],
    ['2', 'sends GET', 6],
    ['3', 'sends GET', 5],
  ];
  // The second part runs only two of them, and they have other numbers there.
  const some = [
    ['0', 'sends GET', 6],
    ['1', 'sends get', 5],
  ];
  const joined = joinReports(
    [report({ 'a.ts': ['Killed'] }, rows), report({ 'b.ts': ['Killed'] }, some)],
    whole('a.ts', 'b.ts'),
  );
  assert.deepEqual(
    joined.testFiles['a.test.ts'].tests.map((row) => row.id),
    ['0', '1', '2', '3'],
  );
  assert.deepEqual(joined.files['a.ts'].mutants[0].coveredBy, ['0', '1', '2', '3']);
  assert.deepEqual(joined.files['b.ts'].mutants[0].coveredBy, ['2', '1']);
});

test('tests of two files with the same name and line stay apart', () => {
  const other = report({ 'b.ts': ['Killed'] });
  other.testFiles = { 'b.test.ts': other.testFiles['a.test.ts'] };
  const joined = joinReports([report({ 'a.ts': ['Killed'] }), other], whole('a.ts', 'b.ts'));
  assert.equal(joined.testFiles['a.test.ts'].tests[0].id, '0');
  assert.equal(joined.testFiles['b.test.ts'].tests[0].id, '1');
  assert.deepEqual(joined.files['b.ts'].mutants[0].killedBy, ['1']);
});

test('a test outside the list, renamed by the change itself, keeps its name with the number of the part', () => {
  const part = report({ 'a.ts': ['Killed'] });
  part.files['a.ts'].mutants[0].killedBy = ['a.test.ts#limit 0'];
  const { mutants } = joinReports([part], whole('a.ts')).files['a.ts'];
  assert.deepEqual(mutants[0].killedBy, ['1-a.test.ts#limit 0']);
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

test('a number that is missing, no text or repeated in a part fails the join before it is changed', () => {
  const parts = () => [
    report({ 'a.ts': ['Killed', 'Killed'] }),
    report({ 'b.ts': ['Killed'] }, [
      ['0', 'one', 1],
      ['1', 'two', 2],
    ]),
  ];
  joinReports(parts(), whole('a.ts', 'b.ts'));
  for (const id of [undefined, null, '', ' ', false, 0, {}, '1']) {
    const mutant = parts();
    mutant[0].files['a.ts'].mutants[0].id = id;
    assert.throws(() => joinReports(mutant, whole('a.ts', 'b.ts')), /no number of its own/);
    const one = parts();
    one[1].testFiles['a.test.ts'].tests[0].id = id;
    assert.throws(() => joinReports(one, whole('a.ts', 'b.ts')), /A test of the report 2 has no/);
  }
  // The same number in another spelling is not one more change.
  for (const id of ['1 ', ' 1', '01', '+1', '1.0', '1e0', 'one']) {
    const mutant = parts();
    mutant[0].files['a.ts'].mutants[0].id = id;
    assert.throws(() => joinReports(mutant, whole('a.ts', 'b.ts')), /report 1 has a wrong number/);
  }
  // Two files of one part share the numbers of the part.
  const both = report({ 'a.ts': ['Killed'], 'b.ts': ['Survived'] });
  assert.throws(
    () => joinReports([both], whole('a.ts', 'b.ts')),
    /A change of the report 1 has no/,
  );
});

test('a file in which no change was tried fails the join and has no score', () => {
  for (const mutants of [[], undefined]) {
    const part = report({ 'a.ts': ['Killed'], 'b.ts': [] });
    part.files['b.ts'].mutants = mutants;
    assert.throws(() => joinReports([part], whole('a.ts', 'b.ts')), /No change was tried in b\.ts/);
    assert.throws(() => score(part), /No change was tried in b\.ts/);
  }
  assert.throws(() => score({ files: {} }), /There is no file/);
});

test('one test is known in every part, in whatever order its place is written; another text of the tests is refused', () => {
  const place = { start: { line: 3, column: 1 }, end: { line: 5, column: 2 } };
  const turned = { end: { column: 2, line: 5 }, start: { column: 1, line: 3 } };
  const parts = [report({ 'a.ts': ['Killed'] }), report({ 'b.ts': ['Killed'] })];
  parts[0].testFiles['a.test.ts'].tests[0].location = place;
  parts[1].testFiles['a.test.ts'].tests[0].location = turned;
  const joined = joinReports(parts, whole('a.ts', 'b.ts'));
  assert.equal(joined.testFiles['a.test.ts'].tests.length, 1);
  for (const [side, name] of [
    ['start', 'line'],
    ['start', 'column'],
    ['end', 'line'],
    ['end', 'column'],
  ]) {
    const other = structuredClone(parts);
    other[1].testFiles['a.test.ts'].tests[0].location[side][name] = 9;
    const { tests } = joinReports(other, whole('a.ts', 'b.ts')).testFiles['a.test.ts'];
    assert.equal(tests.length, 2, `${side} ${name}`);
  }
  parts[1].testFiles['a.test.ts'].source = 'other tests';
  assert.throws(() => joinReports(parts, whole('a.ts', 'b.ts')), /different versions of the tests/);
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
  const chosen = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap((part) => {
    assert.equal(run('mutation-part.mjs', String(part), '11').status, 0);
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
  assert.match(run('mutation-part.mjs', '1', '2').stderr, /ENOENT.*src[\\/]\*\.ts/);
  put('stryker.config.json', '{"mutate":["b.ts"],"mutate":["a.ts"]}');
  assert.match(run('mutation-part.mjs', '1', '1').stderr, /named twice: mutate/);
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

test('a change of the joined report names the part that has found it, also when there are more than nine parts', () => {
  const parts = Array.from({ length: 11 }, (_, index) => index + 1);
  const files = parts.map((part) => `${part}.ts`);
  put('stryker.config.json', JSON.stringify({ mutate: files, thresholds: { break: 80 } }));
  const write = (part, change) => {
    const own = report({ [`${part}.ts`]: ['Killed'] });
    own.files[`${part}.ts`].mutants[0] = {
      ...own.files[`${part}.ts`].mutants[0],
      killedBy: [`${part}.test.ts#renamed`],
      ...change,
    };
    put(`reports/mutation/part-${part}.json`, JSON.stringify(own));
  };
  parts.forEach((part) => write(part));
  assert.equal(run('join-mutation.mjs').status, 0);
  const joined = JSON.parse(readFileSync(join(folder, 'reports/mutation/mutation.json'), 'utf8'));
  for (const part of parts) {
    const [{ id, killedBy }] = joined.files[`${part}.ts`].mutants;
    assert.deepEqual([id, killedBy], [`${part}-0`, [`${part}-${part}.test.ts#renamed`]]);
  }
  write(10, { id: 'x' });
  assert.match(
    run('join-mutation.mjs').stderr,
    /A change of the report 10 has a wrong number: 'x'\./,
  );
});

test('a report that cannot be counted is not saved as the whole one', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  const twice = report({ 'a.ts': ['Killed', 'Killed'] });
  twice.files['a.ts'].mutants[1].id = twice.files['a.ts'].mutants[0].id;
  put('reports/mutation/part-1.json', JSON.stringify(twice));
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /no number of its own/);
  assert.equal(existsSync(join(folder, 'reports/mutation/mutation.json')), false);
});

test('a join that fails leaves no report of an earlier run, and a value named twice fails it', () => {
  const settings = '{"mutate":["a.ts"],"thresholds":{"break":80}}';
  const right = JSON.stringify(report({ 'a.ts': ['Killed'] }));
  const result = join(folder, 'reports/mutation/mutation.json');
  for (const [config, part, message] of [
    [settings, right.replace('"Killed"', '"Survived","status":"Killed"'), /named twice: status/],
    [settings.replace('{"break"', '{"break":0,"break"'), right, /named twice: break/],
    [settings, right.replace('"id":"0"', '"id":""'), /no number of its own/],
  ]) {
    put('stryker.config.json', settings);
    put('reports/mutation/part-1.json', right);
    assert.equal(run('join-mutation.mjs').status, 0);
    assert.equal(existsSync(result), true);
    put('stryker.config.json', config);
    put('reports/mutation/part-1.json', part);
    const failed = run('join-mutation.mjs');
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, message);
    assert.equal(existsSync(result), false);
  }
});

test('the join without any report fails and names the files', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /nothing to change: a\.ts/);
});
