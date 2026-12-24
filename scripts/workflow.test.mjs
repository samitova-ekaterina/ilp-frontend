import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'js-yaml';

const workflow = load(readFileSync('.github/workflows/checks.yml', 'utf8'));
const { jobs } = workflow;
const { 'all-checks': last, ...others } = jobs;
const commandsOf = (job) =>
  job.steps.filter(({ run }) => run).map(({ run }) => run.trim().split('\n'));
/** A condition means the same with and without its brackets. */
const conditionOf = ({ if: condition }) => condition?.replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1');

test('the checks start for develop and main and for every pull request into them, and only read', () => {
  const branches = ['develop', 'main'];
  assert.deepEqual(workflow.on, {
    push: { branches },
    pull_request: { branches },
    workflow_dispatch: null,
  });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
});

test('All checks waits for every other job once and runs whatever their outcome is', () => {
  assert.deepEqual(last.needs.toSorted(), Object.keys(others).toSorted());
  // A job that is skipped counts as green for the rule of the branch.
  assert.equal(conditionOf(last), 'always()');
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
      if (step.if !== undefined) {
        const more = name === 'style' && step.name.startsWith('Check ');
        const style = "!cancelled() && steps.install.outcome == 'success'";
        assert.equal(conditionOf(step), more ? style : 'always()', step.name);
        assert.match(step.name, more ? /^Check / : /^(Save|Write) the |^Fail when /);
      }
    }
  }
});

test('every job runs exactly its commands', () => {
  const summary = (part) => [`node scripts/write-summary.mjs ${part} >> "$GITHUB_STEP_SUMMARY"`];
  const part = '${{ matrix.part }}';
  const parts = '${{ strategy.job-total }}';
  const expected = {
    style: [
      ['npm ci'],
      ['npm run lint'],
      ['npm run lint:styles'],
      ['npm run format:check'],
      summary('style'),
    ],
    build: [
      ['npm ci'],
      [
        'npm run api:types',
        'git status --porcelain -- src/shared/models/api',
        'test -z "$(git status --porcelain -- src/shared/models/api)"',
      ],
      ['npm run build'],
    ],
    tests: [
      ['npm ci'],
      [
        `node --test ${['summary', 'mutation', 'e2e-parts', 'image', 'workflow'].map((name) => `scripts/${name}.test.mjs`).join(' ')}`,
      ],
      ['npm run test'],
      summary('tests'),
    ],
    'e2e-parts': [
      ['npm ci'],
      ['npx playwright install --with-deps chromium firefox webkit'],
      [`npm run test:e2e -- --shard=${part}/${parts} --reporter=list,blob`],
    ],
    e2e: [
      ['npm ci'],
      ['npx playwright merge-reports --config=playwright.config.ts reports/e2e-blob'],
      [
        'npx playwright test --list --reporter=json > reports/e2e-list.json',
        'npx playwright merge-reports --reporter=json reports/e2e-blob > reports/e2e-run.json',
        'node scripts/check-e2e.mjs reports/e2e-list.json reports/e2e-run.json',
      ],
      summary('e2e'),
      ['test "${{ needs.e2e-parts.result }}" = success'],
    ],
    'mutation-parts': [
      ['npm ci'],
      [`node scripts/mutation-part.mjs ${part} ${parts}`],
      ['npm run test:mutation -- reports/stryker-part.json'],
    ],
    mutation: [['node scripts/join-mutation.mjs'], summary('mutation')],
    // One question to npm gives both the report and the outcome.
    libraries: [
      ['npm ci'],
      ['npm run libraries:licences'],
      [
        'mkdir -p reports/audit',
        'npm run --silent libraries:audit -- --json > reports/audit/audit.json || { cat reports/audit/audit.json; exit 1; }',
      ],
      summary('libraries'),
    ],
    image: [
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
  for (const [name, commands] of Object.entries(expected)) {
    assert.deepEqual(commandsOf(jobs[name]), commands, name);
  }
});

test('every summary gets the outcome of the very step that it tells about', () => {
  for (const [name, writers] of Object.entries({
    style: {
      ESLINT: 'npm run lint',
      STYLELINT: 'npm run lint:styles',
      PRETTIER: 'npm run format:check',
    },
    tests: { REPORTED: 'npm run test' },
    e2e: { REPORTED: 'npx playwright merge-reports --config=playwright.config.ts' },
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
    return spawnSync('bash', ['-e', '-c', step.run], { env }).status;
  };
  assert.equal(run(green), 0);
  for (const name of names) {
    for (const result of ['failure', 'cancelled', 'skipped']) {
      assert.notEqual(run({ ...green, [name]: { result } }), 0, `${name} ${result}`);
    }
  }
});
