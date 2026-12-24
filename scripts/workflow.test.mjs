import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'js-yaml';

const workflow = load(readFileSync('.github/workflows/checks.yml', 'utf8'));
const { jobs } = workflow;
const { 'all-checks': last, ...others } = jobs;
/** The steps of a job in their order: the lines of a command, or the name of an action. */
const stepsOf = (job) =>
  job.steps.map(({ run, uses }) => run?.trim().split('\n') ?? uses.replace(/^.*\/|@.*$/g, ''));
const usesAction = (step, name) => step.uses?.startsWith(`actions/${name}@`) ?? false;
/** A condition means the same with and without its brackets. */
const conditionOf = ({ if: condition }) => condition?.replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1');

test('the checks start for develop and main and for every pull request into them, and only read', () => {
  const { push, pull_request: request, workflow_dispatch: byHand, ...more } = workflow.on;
  // The order of the names means nothing, and an event without settings is written in two ways.
  for (const { branches, ...rest } of [push, request]) {
    assert.deepEqual(branches.toSorted(), ['develop', 'main']);
    assert.deepEqual(rest, {});
  }
  assert.ok('workflow_dispatch' in workflow.on);
  assert.deepEqual([byHand ?? {}, more], [{}, {}]);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
});

test('All checks waits for every other job once and runs whatever their outcome is', () => {
  assert.deepEqual(last.needs.toSorted(), Object.keys(others).toSorted());
  // A job that is skipped counts as green for the rule of the branch.
  assert.equal(conditionOf(last), 'always()');
  // The rule of the branches knows the job by its name.
  const { rules } = JSON.parse(readFileSync('.github/rulesets/green-pipeline.json', 'utf8'));
  const { parameters } = rules.find(({ type }) => type === 'required_status_checks');
  assert.deepEqual(
    parameters.required_status_checks.map(({ context }) => context),
    [last.name],
  );
});

test('every job waits for its own ones, and the parts are six and do not stop each other', () => {
  const needs = Object.entries(others).map(([name, job]) => [name, [job.needs ?? []].flat()]);
  assert.deepEqual(Object.fromEntries(needs), {
    style: [],
    build: ['style'],
    tests: ['build'],
    'e2e-parts': ['build'],
    e2e: ['e2e-parts'],
    'mutation-parts': ['build'],
    mutation: ['mutation-parts'],
    libraries: ['build'],
    image: ['build'],
  });
  for (const [name, { strategy }] of Object.entries(jobs)) {
    const divided = { 'fail-fast': false, matrix: { part: [1, 2, 3, 4, 5, 6] } };
    assert.deepEqual(strategy, name.endsWith('-parts') ? divided : undefined, name);
  }
});

test('only the jobs that join parts have a condition, and they run after a failed part too', () => {
  for (const [name, job] of Object.entries(others)) {
    const joins = { e2e: 'e2e-parts', mutation: 'mutation-parts' }[name];
    const condition = joins && `!cancelled() && needs.${joins}.result != 'skipped'`;
    assert.equal(conditionOf(job), condition, name);
  }
});

test('a step that fails makes its job red; the steps after it run only to report, or as one more check of the style', () => {
  assert.equal(workflow.defaults, undefined);
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job['continue-on-error'], undefined, name);
    assert.equal(job.defaults, undefined, name);
    for (const step of job.steps) {
      assert.equal(step['continue-on-error'], undefined, step.name);
      assert.equal(step.shell, undefined, step.name);
    }
    // What tells about a failure runs after a failure too. The site is saved only when it is built.
    for (const step of job.steps) {
      const { run = '' } = step;
      const tells =
        (usesAction(step, 'upload-artifact') && name !== 'build') ||
        run.startsWith('node scripts/write-summary.mjs ') ||
        run.startsWith('test "${{ needs.');
      const more = ['npm run lint:styles', 'npm run format:check'].includes(run);
      const style = "!cancelled() && steps.install.outcome == 'success'";
      const wanted = tells ? 'always()' : more ? style : undefined;
      assert.equal(conditionOf(step), wanted, `${name}: ${step.name}`);
    }
  }
  // The checks of the style ask for the outcome of this step.
  const { steps } = jobs.style;
  assert.deepEqual(
    steps.filter(({ id }) => id === 'install').map(({ run }) => run),
    ['npm ci'],
  );
});

test('every report is saved under its name and taken where it is joined', () => {
  const using = (action) =>
    Object.fromEntries(
      Object.entries(jobs)
        .map(([name, { steps }]) => [name, steps.filter((step) => usesAction(step, action))])
        .filter(([, steps]) => steps.length > 0)
        .map(([name, steps]) => [name, steps.map((step) => step.with)]),
    );
  const part = '${{ matrix.part }}';
  const paths = (...list) => `${list.join('\n')}\n`;
  const strict = { 'if-no-files-found': 'error' };
  // An empty saving is a mistake too: the steps before it have written nothing.
  assert.deepEqual(using('upload-artifact'), {
    build: [{ name: 'site', path: 'dist', ...strict }],
    tests: [{ name: 'test-and-coverage-reports', path: 'reports', ...strict }],
    'e2e-parts': [
      {
        name: `end-to-end-part-${part}`,
        path: paths('reports/e2e-blob', 'reports/e2e-results'),
        ...strict,
        overwrite: true,
      },
    ],
    e2e: [
      {
        name: 'end-to-end-report',
        path: paths(
          'reports/e2e',
          'reports/e2e-blob/resources',
          'reports/e2e-results',
          'reports/tests/junit-e2e.xml',
        ),
        ...strict,
        overwrite: true,
      },
    ],
    'mutation-parts': [
      { name: `mutation-part-${part}`, path: 'reports/mutation', ...strict, overwrite: true },
    ],
    mutation: [{ name: 'mutation-report', path: 'reports/mutation', ...strict, overwrite: true }],
    libraries: [
      { name: 'library-reports', path: paths('reports/licences', 'reports/audit'), ...strict },
    ],
  });
  const joined = { 'merge-multiple': true };
  assert.deepEqual(using('download-artifact'), {
    e2e: [{ pattern: 'end-to-end-part-*', path: 'reports', ...joined }],
    mutation: [{ pattern: 'mutation-part-*', path: 'reports/mutation', ...joined }],
  });
});

test('every job takes exactly its steps, in their order: what is saved or joined is there before', () => {
  const summary = (part) => [`node scripts/write-summary.mjs ${part} >> "$GITHUB_STEP_SUMMARY"`];
  const part = '${{ matrix.part }}';
  const parts = '${{ strategy.job-total }}';
  const start = ['checkout', 'setup-node'];
  const expected = {
    style: [
      ...start,
      ['npm ci'],
      ['npm run lint'],
      ['npm run lint:styles'],
      ['npm run format:check'],
      summary('style'),
    ],
    build: [
      ...start,
      ['npm ci'],
      [
        'npm run api:types',
        'git status --porcelain -- src/shared/models/api',
        'test -z "$(git status --porcelain -- src/shared/models/api)"',
      ],
      ['npm run build'],
      'upload-artifact',
    ],
    tests: [
      ...start,
      ['npm ci'],
      [
        `node --test ${['json', 'summary', 'mutation', 'e2e-parts', 'image', 'workflow'].map((name) => `scripts/${name}.test.mjs`).join(' ')}`,
      ],
      ['npm run test'],
      'upload-artifact',
      summary('tests'),
    ],
    'e2e-parts': [
      ...start,
      ['npm ci'],
      'cache',
      ['npx playwright install --with-deps chromium firefox webkit'],
      [`npm run test:e2e -- --shard=${part}/${parts} --reporter=list,blob`],
      'upload-artifact',
    ],
    e2e: [
      ...start,
      ['npm ci'],
      'download-artifact',
      ['npx playwright merge-reports --config=playwright.config.ts reports/e2e-blob'],
      [
        'npx playwright test --list --reporter=json > reports/e2e-list.json',
        'npx playwright merge-reports --reporter=json reports/e2e-blob > reports/e2e-run.json',
        'node scripts/check-e2e.mjs reports/e2e-list.json reports/e2e-run.json reports/tests/junit-e2e.xml',
      ],
      'upload-artifact',
      summary('e2e'),
      ['test "${{ needs.e2e-parts.result }}" = success'],
    ],
    'mutation-parts': [
      ...start,
      ['npm ci'],
      [`node scripts/mutation-part.mjs ${part} ${parts}`],
      ['npm run test:mutation -- reports/stryker-part.json'],
      'upload-artifact',
    ],
    mutation: [
      ...start,
      'download-artifact',
      ['node scripts/join-mutation.mjs'],
      'upload-artifact',
      summary('mutation'),
    ],
    // One question to npm gives both the report and the outcome.
    libraries: [
      ...start,
      ['npm ci'],
      ['npm run libraries:licences'],
      [
        'mkdir -p reports/audit',
        'npm run --silent libraries:audit -- --json > reports/audit/audit.json || { cat reports/audit/audit.json; exit 1; }',
      ],
      'upload-artifact',
      summary('libraries'),
    ],
    image: [
      ...start,
      ['node scripts/pull-images.mjs'],
      [
        'docker build --target build --tag ilp-frontend:built .',
        'docker build --tag ilp-frontend:check .',
      ],
      ['node scripts/check-image.mjs ilp-frontend:check ilp-frontend:built'],
      summary('image'),
    ],
  };
  assert.deepEqual(Object.keys(others).toSorted(), Object.keys(expected).toSorted());
  for (const [name, steps] of Object.entries(expected)) {
    assert.deepEqual(stepsOf(jobs[name]), steps, name);
  }
  // Without these the parts have no report to join, the image can hang for hours, and any vulnerability or none fails the run.
  const [shard] = jobs['e2e-parts'].steps.filter(({ run }) => run?.includes('--shard='));
  assert.deepEqual(shard.env, { PLAYWRIGHT_BLOB_OUTPUT_DIR: 'reports/e2e-blob' });
  assert.equal(jobs.image['timeout-minutes'], 15);
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(scripts['libraries:audit'], 'npm audit --audit-level=critical');
});

test('every summary gets the outcome of the very step that it tells about', () => {
  for (const [name, writers] of Object.entries({
    style: {
      ESLINT: 'npm run lint',
      STYLELINT: 'npm run lint:styles',
      PRETTIER: 'npm run format:check',
    },
    tests: { REPORTED: 'npm run test' },
    e2e: {
      REPORTED: 'npx playwright merge-reports --config=playwright.config.ts',
      CHECKED: 'npx playwright test --list',
    },
    mutation: { REPORTED: 'node scripts/join-mutation.mjs' },
    libraries: { LICENCES: 'npm run libraries:licences', REPORTED: 'mkdir -p reports/audit' },
    image: { BUILD: 'docker build', CHECK: 'node scripts/check-image.mjs' },
  })) {
    const { steps } = jobs[name];
    const summary = steps.find(({ run }) => run?.includes(`write-summary.mjs ${name} `));
    const wanted = Object.entries(writers).map(([key, command]) => {
      const matches = ({ run = '' }) =>
        run.split('\n')[0] === command || run.startsWith(`${command} `);
      const [writer, ...more] = steps.filter(matches);
      assert.equal(more.length, 0, command);
      assert.ok(writer.id && steps.indexOf(writer) < steps.indexOf(summary), command);
      return [key, `\${{ steps.${writer.id}.outcome }}`];
    });
    const parts = name === 'e2e' && { PARTS: '${{ needs.e2e-parts.result }}' };
    assert.deepEqual(summary.env, { ...Object.fromEntries(wanted), ...parts }, name);
  }
});

// GitHub has jq on its machines; a computer without it leaves this test out, the pipeline never does.
const noJq = !process.env.CI && spawnSync('jq', ['--version']).status !== 0;

test('the command of All checks is red as soon as one job is not green', { skip: noJq }, () => {
  const [step] = last.steps;
  assert.equal(last.steps.length, 1);
  assert.deepEqual(step.env, { RESULTS: '${{ toJSON(needs) }}' });
  const names = Object.keys(others);
  const green = Object.fromEntries(names.map((name) => [name, { result: 'success' }]));
  const run = (results) => {
    const env = { ...process.env, RESULTS: JSON.stringify(results) };
    // The shell that GitHub takes when a step names none.
    const { status, signal, error } = spawnSync('bash', ['-e', '-c', step.run], { env });
    assert.deepEqual([signal, error], [null, undefined]);
    return status;
  };
  assert.equal(run(green), 0);
  for (const name of names) {
    for (const result of ['failure', 'cancelled', 'skipped']) {
      assert.equal(run({ ...green, [name]: { result } }), 1, `${name} ${result}`);
    }
  }
});
