import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { HtmlReporter } from '../node_modules/@stryker-mutator/core/dist/src/reporters/html-reporter.js';
import {
  ANOTHER_PART,
  isOwn,
  joinReports,
  partSettings,
  reaches,
  score,
  wholePage,
} from './mutation.mjs';
import { strykerPlugins, strykerValidationSchema } from './mutation-share.mjs';

const scripts = dirname(fileURLToPath(import.meta.url));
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

/** The report of one part. The changes are numbered through all the files, and of those of other parts Stryker writes less. */
function report(files, tests = ONE_TEST, { part, parts } = { part: 1, parts: 1 }) {
  const numbers = tests.map(([id]) => id);
  let next = 0;
  const change = (status, index) => {
    const number = next++;
    const own = number % parts === part - 1;
    return {
      id: String(number),
      location: { start: { line: index + 1, column: 1 }, end: { line: index + 1, column: 5 } },
      mutatorName: 'BooleanLiteral',
      replacement: 'false',
      ...(own
        ? { status, killedBy: [numbers[0]] }
        : { status: 'CompileError', statusReason: ANOTHER_PART }),
      coveredBy: numbers,
    };
  };
  return {
    schemaVersion: '2',
    config: { mutate: Object.keys(files) },
    thresholds: { high: 90, low: 80, break: null },
    files: Object.fromEntries(
      Object.entries(files).map(([name, statuses]) => [
        name,
        { source: name, mutants: statuses.map(change) },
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

/** Joins the reports as the script does it: each one goes with the name of its file. */
function joinAll(reports, settings) {
  return joinReports(
    reports.map((content, index) => [`part-${index + 1}.json`, content]),
    settings,
  );
}

/** The reports of all the parts of one run, each with its own numbers of the tests. */
function reportsOf(files, ...testsOfParts) {
  const parts = testsOfParts.length;
  return testsOfParts.map((tests, index) => report(files, tests, { part: index + 1, parts }));
}

const twoOf = (files) => reportsOf(files, ONE_TEST, ONE_TEST);

test('every change belongs to one part by its number, also when some numbers are missing, and neighbours go to different parts', () => {
  const numbers = Array.from({ length: 100 }, (_, id) => id).filter((id) => id % 7 !== 3);
  for (const parts of [1, 2, 12]) {
    for (const id of numbers) {
      const all = Array.from({ length: parts }, (_, index) => ({ part: index + 1, parts }));
      const own = all.filter((share) => isOwn(String(id), share)).map(({ part }) => part);
      assert.deepEqual(own, [(id % parts) + 1]);
    }
  }
});

test('a part keeps the settings and all the files, takes its share and leaves the threshold to the join', () => {
  const settings = {
    testRunner: 'vitest',
    mutate: ['a.ts', 'b.ts'],
    jsonReporter: { fileName: 'reports/mutation/mutation.json' },
    thresholds: { high: 90, low: 80, break: 80 },
  };
  assert.deepEqual(partSettings(settings, { part: 2, parts: 3 }), {
    testRunner: 'vitest',
    mutate: ['a.ts', 'b.ts'],
    plugins: ['@stryker-mutator/*', './scripts/mutation-share.mjs'],
    checkers: ['share'],
    share: { part: 2, parts: 3 },
    reporters: ['clear-text', 'progress', 'html', 'json'],
    clearTextReporter: { reportTests: false, reportScoreTable: false },
    htmlReporter: { fileName: 'reports/mutation/part-2.html' },
    jsonReporter: { fileName: 'reports/mutation/part-2.json' },
    thresholds: { high: 90, low: 80, break: null },
  });
});

test('the plugin lets Stryker test the changes of its part, first the ones that work while a file is being loaded, and answers for the others with one reason', async () => {
  const [{ kind, name, injectableClass: Share }, ...more] = strykerPlugins;
  assert.deepEqual([kind, name, Share.inject, more], ['Checker', 'share', ['options'], []]);
  const share = new Share({ share: { part: 2, parts: 3 } });
  await share.init();
  const atLoading = ['0', '7', '13'];
  const changes = ['0', '1', '2', '4', '7', '10', '13'].map((id) => ({
    id,
    static: atLoading.includes(id),
  }));
  assert.deepEqual(await share.group(changes), [['7'], ['13'], ['0', '1', '2', '4', '10']]);
  const own = { status: 'passed' };
  const another = { status: 'compileError', reason: ANOTHER_PART };
  assert.deepEqual(await share.check(changes), {
    0: another,
    1: own,
    2: another,
    4: own,
    7: own,
    10: own,
    13: own,
  });
  // Stryker stops at a setting that its schema does not allow.
  const number = { type: 'integer', minimum: 1 };
  assert.deepEqual(strykerValidationSchema.properties.share, {
    type: 'object',
    properties: { part: number, parts: number },
    required: ['part', 'parts'],
  });
});

test('the settings leave out no kind of change and no part of a file', () => {
  const { mutate, ...others } = JSON.parse(
    readFileSync(join(scripts, '..', 'stryker.config.json'), 'utf8'),
  );
  assert.deepEqual(
    mutate.filter((name) => !/^src\/[\w/]+\.ts$/.test(name)),
    [],
  );
  // One more setting can make Stryker test less, and the score would not show it: whoever adds one says it here too.
  assert.deepEqual(others, {
    $schema: './node_modules/@stryker-mutator/core/schema/stryker-schema.json',
    testRunner: 'vitest',
    vitest: { configFile: 'vitest.mutation.config.ts' },
    coverageAnalysis: 'perTest',
    // A change that reaches the limit counts as noticed, so the limit has to be longer than any run of all the tests.
    timeoutMS: 180_000,
    reporters: ['clear-text', 'progress', 'html', 'json'],
    htmlReporter: { fileName: 'reports/mutation/index.html' },
    jsonReporter: { fileName: 'reports/mutation/mutation.json' },
    thresholds: { high: 90, low: 80, break: 80 },
    tempDirName: 'reports/.stryker-tmp',
  });
});

test('for a change its own tests run first and the others in the usual order; the first run takes every processor and a process for each file', async () => {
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
  const project = {
    name: '',
    config: { isolate: true, sequence: { groupOrder: 0 } },
    createSpecification: (moduleId, options, pool) => ({ moduleId, options, pool, project }),
  };
  const files = Object.keys(durations).map((name) => ({ moduleId: `/work/${name}`, project }));
  const cache = {
    getTestSpecificationResult: ({ moduleId }) => ({
      failed: false,
      duration: durations[moduleId.slice('/work/'.length)],
    }),
  };
  const runFor = async (related) => {
    const sequencer = new sequence.sequencer({ config: { related }, projects: [project], cache });
    const sorted = await sequencer.sort(files.toReversed());
    const names = sorted.map(({ moduleId }) => moduleId.slice('/work/'.length)).join(' ');
    return {
      names,
      pools: new Set(sorted.map(({ pool }) => pool)),
      workers: project.config.maxWorkers,
    };
  };
  const usually = 'src/a.test.ts src/page.test.tsx src/b.test.ts b.test.ts';
  // Before any change Stryker names all the files that it is going to change, here two.
  assert.deepEqual(await runFor(['/work/src/b.ts', '/work/src/page.tsx']), {
    names: usually,
    pools: new Set(['forks']),
    workers: availableParallelism(),
  });
  for (const [related, names] of [
    [['/work/src/b.ts'], 'src/b.test.ts src/a.test.ts src/page.test.tsx b.test.ts'],
    [['/work/src/page.tsx'], 'src/page.test.tsx src/a.test.ts src/b.test.ts b.test.ts'],
    // A file without tests of its own and no name at all.
    [['/work/src/other.ts'], usually],
    [undefined, usually],
  ]) {
    // The files stay as vitest gave them, in the pool of the settings.
    assert.deepEqual(await runFor(related), { names, pools: new Set([undefined]), workers: 1 });
  }
});

test('the joined report takes every result from the part that has tested the change', () => {
  const files = {
    'a.ts': ['Killed', 'Survived', 'NoCoverage'],
    'b.ts': ['Timeout', 'RuntimeError'],
  };
  for (const tests of [[ONE_TEST], [ONE_TEST, ONE_TEST], Array(5).fill(ONE_TEST)]) {
    const joined = joinAll(reportsOf(files, ...tests), whole('a.ts', 'b.ts'));
    const statuses = Object.entries(joined.files).map(([name, { mutants }]) => [
      name,
      mutants.map(({ status }) => status),
    ]);
    assert.deepEqual(Object.fromEntries(statuses), files);
    assert.equal(joined.schemaVersion, '2');
    assert.deepEqual(joined.config, whole('a.ts', 'b.ts'));
    assert.equal(joined.thresholds.break, 80);
  }
});

test('a file and a change keep all that Stryker wrote about them', () => {
  const parts = twoOf({ 'a.ts': ['Killed'], 'b.ts': ['Survived'] });
  Object.assign(parts[1].files['b.ts'].mutants[0], { static: true, duration: 12 });
  const joined = joinAll(parts, whole('a.ts', 'b.ts'));
  assert.equal(joined.files['b.ts'].source, 'b.ts');
  assert.deepEqual(joined.files['b.ts'].mutants, [
    {
      id: '1',
      location: { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } },
      mutatorName: 'BooleanLiteral',
      replacement: 'false',
      status: 'Survived',
      killedBy: ['0'],
      coveredBy: ['0'],
      static: true,
      duration: 12,
    },
  ]);
});

test('a test of two parts is one test of the whole, whatever its number in each part is', () => {
  const joined = joinAll(
    reportsOf(
      { 'a.ts': ['Killed'], 'b.ts': ['Killed'] },
      [
        ['0', 'shows the page', 3],
        ['1', 'hides the page', 8],
      ],
      [
        ['0', 'hides the page', 8],
        ['1', 'shows the page', 3],
      ],
    ),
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
  const joined = joinAll(
    reportsOf({ 'a.ts': ['Killed'], 'b.ts': ['Killed'] }, rows, some),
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
  const parts = twoOf({ 'a.ts': ['Killed'], 'b.ts': ['Killed'] });
  parts[1].testFiles = { 'b.test.ts': parts[1].testFiles['a.test.ts'] };
  const joined = joinAll(parts, whole('a.ts', 'b.ts'));
  assert.equal(joined.testFiles['a.test.ts'].tests[0].id, '0');
  assert.equal(joined.testFiles['b.test.ts'].tests[0].id, '1');
  assert.deepEqual(joined.files['b.ts'].mutants[0].killedBy, ['1']);
});

test('a test outside the list, renamed by the change itself, keeps its name', () => {
  const part = report({ 'a.ts': ['Killed'] });
  part.files['a.ts'].mutants[0].killedBy = ['a.test.ts#limit 0'];
  const { mutants } = joinAll([part], whole('a.ts')).files['a.ts'];
  assert.deepEqual(mutants[0].killedBy, ['a.test.ts#limit 0']);
});

test('a number of a test that the list of its part does not have fails the join: in the whole it would name another test', () => {
  for (const key of ['coveredBy', 'killedBy']) {
    for (const list of [{ 'a.test.ts': { source: 'the tests', tests: [] } }, undefined]) {
      const parts = twoOf({ 'a.ts': ['Killed', 'Killed'] });
      parts[1].testFiles = list;
      const other = { coveredBy: 'killedBy', killedBy: 'coveredBy' }[key];
      delete parts[1].files['a.ts'].mutants[1][other];
      assert.throws(
        () => joinAll(parts, whole('a.ts')),
        /A change of the report part-2\.json names the test 0, and its list/,
      );
    }
  }
});

test('a mutant that no test covers stays without tests', () => {
  const part = report({ 'a.ts': ['NoCoverage'] });
  part.files['a.ts'].mutants = [{ id: '0', status: 'NoCoverage' }];
  const { mutants } = joinAll([part], whole('a.ts')).files['a.ts'];
  assert.deepEqual(mutants, [{ id: '0', status: 'NoCoverage' }]);
});

test('a file that is missing or not in the settings fails the join by its name', () => {
  const parts = twoOf({ 'a.ts': ['Killed', 'Killed'] });
  assert.throws(
    () => joinAll(parts, whole('a.ts', 'b.ts')),
    /nothing to change: b\.ts; not expected: none/,
  );
  assert.throws(() => joinAll(parts, whole()), /nothing to change: none; not expected: a\.ts/);
  assert.throws(() => joinAll([], whole('a.ts')), /nothing to change: a\.ts/);
});

test('a change that no part or more than one has tested fails the join and is named', () => {
  const files = { 'a.ts': ['Killed', 'Killed', 'Killed'], 'b.ts': ['Killed', 'Survived'] };
  const parts = () => reportsOf(files, ONE_TEST, ONE_TEST, ONE_TEST);
  const join = (reports) => () => joinAll(reports, whole('a.ts', 'b.ts'));
  assert.doesNotThrow(join(parts()));
  const [first, , third] = parts();
  assert.throws(
    join([first, third]),
    /The 2 reports do not make the whole\. Of the 5 changes not tested: 2, as \["1","a\.ts",\[2,1,2,5\],"BooleanLiteral","false"\]\./,
  );
  assert.throws(join([...parts(), third]), /Of the 5 changes tested more than once: 1, as \["2",/);
  assert.throws(
    join([first, first, third]),
    /not tested: 2, as \["1",.*; tested more than once: 2, as \["0",/,
  );
});

test('the parts must name the same changes: another number, place or text of one fails the join', () => {
  const place = (side, name) => (change) => {
    change.location[side][name] = 9;
  };
  for (const spoil of [
    (change) => (change.id = '7'),
    (change) => (change.mutatorName = 'StringLiteral'),
    (change) => (change.replacement = 'true'),
    place('start', 'line'),
    place('start', 'column'),
    place('end', 'line'),
    place('end', 'column'),
  ]) {
    for (const index of [0, 1]) {
      const parts = twoOf({ 'a.ts': ['Killed', 'Killed'] });
      spoil(parts[index].files['a.ts'].mutants[1]);
      assert.throws(() => joinAll(parts, whole('a.ts')), /unknown to a part: 2, as \["/);
    }
  }
  const parts = twoOf({ 'a.ts': ['Killed', 'Killed'] });
  parts[1].files['b.ts'] = parts[1].files['a.ts'];
  delete parts[1].files['a.ts'];
  assert.throws(() => joinAll(parts, whole('a.ts')), /Of the 4 changes unknown to a part: 4/);
});

test('the parts must have changed the same code, also when the changes themselves look alike', () => {
  for (const index of [0, 1]) {
    const parts = twoOf({ 'a.ts': ['Killed', 'Killed'], 'b.ts': ['Killed'] });
    parts[index].files['b.ts'].source = 'another text';
    assert.throws(
      () => joinAll(parts, whole('a.ts', 'b.ts')),
      /The report part-2\.json is about another version of b\.ts/,
    );
    for (const report of parts) {
      delete report.files['b.ts'].source;
    }
    assert.throws(() => joinAll(parts, whole('a.ts', 'b.ts')), /do not show the code of b\.ts/);
  }
});

test('a change that is left out, in one part or in all of them, fails the join: the score would not show it', () => {
  // The words of Stryker for the setting ignoreStatic and the words of a comment in the code.
  for (const statusReason of ['Static mutant (and "ignoreStatic" was enabled)', 'not needed']) {
    for (const those of [[0], [1], [0, 1]]) {
      const parts = twoOf({ 'a.ts': ['Killed', 'Survived'] });
      for (const index of those) {
        Object.assign(parts[index].files['a.ts'].mutants[1], { status: 'Ignored', statusReason });
      }
      assert.throws(() => joinAll(parts, whole('a.ts')), /Of the 2 changes left out: 1, as \["1",/);
    }
  }
});

test('only an error with the words about another part is no answer; one of the two alone is a second result', () => {
  for (const [status, statusReason] of [
    ['Killed', ANOTHER_PART],
    ['Survived', ANOTHER_PART],
    ['Unknown', ANOTHER_PART],
    ['CompileError', 'another reason'],
    ['CompileError', undefined],
  ]) {
    for (const index of [0, 1]) {
      const parts = twoOf({ 'a.ts': ['Killed', 'Killed'] });
      Object.assign(parts[index].files['a.ts'].mutants[1 - index], { status, statusReason });
      assert.throws(() => joinAll(parts, whole('a.ts')), /changes tested more than once: 1, as/);
    }
  }
});

test('a number that is missing, no text or repeated in a part fails the join', () => {
  const two = [
    ['0', 'one', 1],
    ['1', 'two', 2],
  ];
  const parts = () => reportsOf({ 'a.ts': ['Killed', 'Killed'] }, ONE_TEST, two);
  joinAll(parts(), whole('a.ts'));
  for (const id of [undefined, null, '', ' ', false, 0, {}, '1']) {
    const mutant = parts();
    mutant[0].files['a.ts'].mutants[0].id = id;
    assert.throws(() => joinAll(mutant, whole('a.ts')), /no number of its own/);
    const one = parts();
    one[1].testFiles['a.test.ts'].tests[0].id = id;
    assert.throws(() => joinAll(one, whole('a.ts')), /A test of the report part-2\.json has no/);
  }
  // The same number in another spelling is not one more change.
  for (const id of ['1 ', ' 1', '01', '+1', '1.0', '1e0', 'one']) {
    const mutant = parts();
    mutant[0].files['a.ts'].mutants[0].id = id;
    assert.throws(() => joinAll(mutant, whole('a.ts')), /report part-1\.json has a wrong number/);
  }
  // Two files of one part share the numbers of the part.
  const both = report({ 'a.ts': ['Killed'], 'b.ts': ['Survived'] });
  both.files['b.ts'].mutants[0].id = '0';
  assert.throws(
    () => joinAll([both], whole('a.ts', 'b.ts')),
    /A change of the report part-1\.json has no/,
  );
});

test('a file in which no change was tried fails the join and has no score', () => {
  for (const mutants of [[], undefined]) {
    const part = report({ 'a.ts': ['Killed'], 'b.ts': [] });
    part.files['b.ts'].mutants = mutants;
    assert.throws(() => joinAll([part], whole('a.ts', 'b.ts')), /No change was tried in b\.ts/);
    assert.throws(() => score(part), /No change was tried in b\.ts/);
  }
  assert.throws(() => score({ files: {} }), /There is no file/);
});

test('one test is known in every part, in whatever order its place is written; another text of the tests is refused', () => {
  const place = { start: { line: 3, column: 1 }, end: { line: 5, column: 2 } };
  const turned = { end: { column: 2, line: 5 }, start: { column: 1, line: 3 } };
  const parts = twoOf({ 'a.ts': ['Killed'], 'b.ts': ['Killed'] });
  parts[0].testFiles['a.test.ts'].tests[0].location = place;
  parts[1].testFiles['a.test.ts'].tests[0].location = turned;
  const joined = joinAll(parts, whole('a.ts', 'b.ts'));
  assert.equal(joined.testFiles['a.test.ts'].tests.length, 1);
  for (const [side, name] of [
    ['start', 'line'],
    ['start', 'column'],
    ['end', 'line'],
    ['end', 'column'],
  ]) {
    const other = structuredClone(parts);
    other[1].testFiles['a.test.ts'].tests[0].location[side][name] = 9;
    const { tests } = joinAll(other, whole('a.ts', 'b.ts')).testFiles['a.test.ts'];
    assert.equal(tests.length, 2, `${side} ${name}`);
  }
  parts[1].testFiles['a.test.ts'].source = 'other tests';
  assert.throws(() => joinAll(parts, whole('a.ts', 'b.ts')), /different versions of the tests/);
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

/** The page that Stryker itself makes of a report. */
async function pageOf(content) {
  const fileName = join(folder, 'page.html');
  const reporter = new HtmlReporter({ htmlReporter: { fileName } }, { debug() {}, info() {} });
  reporter.onMutationTestReportReady(content);
  await reporter.wrapUp();
  return readFileSync(fileName, 'utf8');
}

/** The report that the element of the page gets from its script. The first script, which draws the element, needs a real browser and is left out. */
function shownBy(page) {
  const { window } = new JSDOM(page.replace(/<script>[^]*?<\/script>/, ''), {
    runScripts: 'dangerously',
  });
  const { report: shown } = window.document.querySelector('mutation-test-report-app');
  return JSON.parse(JSON.stringify(shown));
}

/** The report inside a page, read back as the browser reads it. */
function reportIn(page) {
  const [, text, ...more] = page.split(/\n *app\.report = ([^\n]*);\n/);
  assert.equal(more.length, 1);
  return JSON.parse(text);
}

test('the page of the whole is the page of a part with the joined report in it, and it shows that report', async () => {
  const joined = report({ 'b.ts': ['Killed'] });
  joined.files['b.ts'].source = "1 < 2 '</script><!--' $& $1 \u2028 \napp.report = 1;";
  const pages = [];
  for (const part of twoOf({ 'a.ts': ['Killed', 'Survived'] })) {
    pages.push(await pageOf(part));
  }
  const written = wholePage(pages, joined);
  assert.deepEqual(reportIn(written), joined);
  assert.doesNotMatch(written, /a\.ts/);
  // Only the page itself ends its scripts, as before.
  assert.equal(written.split('</script>').length, pages[0].split('</script>').length);
  assert.equal(wholePage([written], joined), written);
  assert.deepEqual(shownBy(written), joined);
  // Without the element, or cut anywhere in one of the pages, the page would stay empty or miss a part of itself.
  const [first, second] = pages;
  const place = second.indexOf('app.report = ');
  assert.throws(
    () => wholePage([second.slice(second.lastIndexOf('<script>', place))], joined),
    /has nothing that shows the report/,
  );
  for (const damaged of [
    second.slice(100),
    second.slice(0, second.indexOf('\n', place) + 1),
    second.replace('<mutation-test-report-app', '<mutation-test-report-app hidden'),
  ]) {
    assert.throws(() => wholePage([first, damaged], joined), /not alike: one of them is damaged/);
    assert.throws(() => wholePage([damaged, first], joined), /not alike: one of them is damaged/);
  }
});

test('a page without the place for the report, or with two, is refused', () => {
  const element = '<mutation-test-report-app>';
  const place = '\n      app.report = {};';
  assert.equal(
    wholePage([`${element}<script>${place}\n</script>`], 1),
    `${element}<script>\n      app.report = 1;\n</script>`,
  );
  for (const page of ['', element, `${element}${place}${place}`, `${element} app.report = {};`]) {
    assert.throws(() => wholePage([page], {}), /no place for the report, or more than one/);
  }
});

test('the script writes the settings of a part for the real settings', () => {
  const settings = readFileSync(join(scripts, '..', 'stryker.config.json'), 'utf8');
  put('stryker.config.json', settings);
  const { status, stdout } = run('mutation-part.mjs', '11', '12');
  assert.equal(status, 0);
  assert.equal(
    stdout,
    'Part 11 of 12: it tests the changes whose number divided by 12 leaves 10.\n',
  );
  const written = JSON.parse(readFileSync(join(folder, 'reports/stryker-part.json'), 'utf8'));
  assert.deepEqual(written, partSettings(JSON.parse(settings), { part: 11, parts: 12 }));
});

test('a part out of range, a number that is missing and a value named twice stop the script', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'] }));
  for (const args of [['0', '2'], ['3', '2'], ['1.5', '2'], ['1'], []]) {
    assert.match(run('mutation-part.mjs', ...args).stderr, /The number of the part/);
  }
  put('stryker.config.json', '{"mutate":["b.ts"],"mutate":["a.ts"]}');
  assert.match(run('mutation-part.mjs', '1', '1').stderr, /named twice: mutate/);
});

/** Puts the reports and the pages of the parts where the join looks for them. */
function putParts(reports) {
  reports.forEach((content, index) => {
    const text = JSON.stringify(content);
    put(`reports/mutation-parts/part-${index + 1}.json`, text);
    put(
      `reports/mutation-parts/part-${index + 1}.html`,
      `<mutation-test-report-app><script>\n app.report = ${text};\n`,
    );
  });
}

test('the join writes one report and its page and follows the threshold for all the parts together', () => {
  const settings = (least) =>
    put(
      'stryker.config.json',
      JSON.stringify({ mutate: ['a.ts', 'b.ts'], thresholds: { break: least } }),
    );
  // The first part alone is below the threshold, and both together are not.
  putParts(twoOf({ 'a.ts': Array(4).fill('Killed'), 'b.ts': ['Survived'] }));
  // A report of an earlier run, whole or of a part, is not left beside the new one.
  put('reports/mutation/part-1.json', 'old');
  settings(80);
  const passed = run('join-mutation.mjs');
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /noticed 80\.00 % of the changes; at least 80 % is expected/);
  settings(81);
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /at least 81 % is expected/);
  assert.deepEqual(readdirSync(join(folder, 'reports/mutation')), ['index.html', 'mutation.json']);
  const written = (name) => readFileSync(join(folder, 'reports/mutation', name), 'utf8');
  const joined = JSON.parse(written('mutation.json'));
  assert.deepEqual(Object.keys(joined.files), ['a.ts', 'b.ts']);
  assert.equal(joined.files['b.ts'].mutants[0].status, 'Survived');
  assert.deepEqual(reportIn(written('index.html')), joined);
});

test('changes that have no result are counted, and more than one of a hundred fails the join', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  for (const [statuses, code, all = 100] of [
    [['RuntimeError'], 0],
    [['RuntimeError', 'RuntimeError'], 0, 200],
    [['Survived', 'NoCoverage', 'Timeout', 'CompileError'], 0],
    [['RuntimeError', 'RuntimeError'], 1],
    [['RuntimeError', 'CompileError'], 1],
  ]) {
    const files = {
      'a.ts': [...statuses, ...Array(all - statuses.length).fill('Killed')],
    };
    putParts([report(files)]);
    const { status, stdout } = run('join-mutation.mjs');
    const stopped = statuses.filter((name) => name.endsWith('Error')).length;
    assert.ok(
      stdout.includes(`${stopped} of the ${all} changes stopped the run of the tests`),
      stdout,
    );
    assert.equal(status, code, statuses.join());
  }
});

test('a page that cannot be made leaves no report', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  for (const damaged of [1, 2]) {
    putParts(twoOf({ 'a.ts': ['Killed', 'Killed'] }));
    put(`reports/mutation-parts/part-${damaged}.html`, '<html></html>');
    const { status, stderr } = run('join-mutation.mjs');
    assert.equal(status, 1);
    assert.match(stderr, /no place for the report/);
    assert.equal(existsSync(join(folder, 'reports/mutation')), false);
  }
});

test('a mistake in a report is told with the name of its file, also when there are more than nine parts or one is missing', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  const parts = reportsOf({ 'a.ts': Array(22).fill('Killed') }, ...Array(11).fill(ONE_TEST));
  putParts(parts);
  assert.equal(run('join-mutation.mjs').status, 0);
  parts[9].files['a.ts'].mutants[0].id = 'x';
  putParts(parts);
  const wrong = /A change of the report part-10\.json has a wrong number: 'x'\./;
  assert.match(run('join-mutation.mjs').stderr, wrong);
  // A part that is missing in the middle does not move the others.
  rmSync(join(folder, 'reports/mutation-parts/part-2.json'));
  assert.match(run('join-mutation.mjs').stderr, wrong);
});

test('a report that cannot be counted is not saved as the whole one', () => {
  put('stryker.config.json', JSON.stringify({ mutate: ['a.ts'], thresholds: { break: 80 } }));
  const twice = report({ 'a.ts': ['Killed', 'Killed'] });
  twice.files['a.ts'].mutants[1].id = twice.files['a.ts'].mutants[0].id;
  putParts([twice]);
  const failed = run('join-mutation.mjs');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /no number of its own/);
  assert.equal(existsSync(join(folder, 'reports/mutation/mutation.json')), false);
});

test('a join that fails leaves no report of an earlier run, and a value named twice fails it', () => {
  const settings = '{"mutate":["a.ts"],"thresholds":{"break":80}}';
  const right = JSON.stringify(report({ 'a.ts': ['Killed'] }));
  const result = join(folder, 'reports/mutation');
  for (const [config, part, message] of [
    [settings, right.replace('"Killed"', '"Survived","status":"Killed"'), /named twice: status/],
    [settings.replace('{"break"', '{"break":0,"break"'), right, /named twice: break/],
    [settings, right.replace('"id":"0"', '"id":""'), /no number of its own/],
  ]) {
    put('stryker.config.json', settings);
    putParts([JSON.parse(right)]);
    assert.equal(run('join-mutation.mjs').status, 0);
    assert.equal(existsSync(result), true);
    put('stryker.config.json', config);
    put('reports/mutation-parts/part-1.json', part);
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
