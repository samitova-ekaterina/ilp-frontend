import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'js-yaml';

const workflow = load(readFileSync('.github/workflows/checks.yml', 'utf8'));
const { jobs } = workflow;
const { 'all-checks': last, ...others } = jobs;
const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
/** The command of a step without the empty space around it, which means nothing to the shell; an action has none. */
const commandOf = ({ run = '' }) => run.trim();
/** The steps of a job in their order: the lines of a command, or the name of an action. */
const stepsOf = (job) =>
  job.steps.map((step) =>
    step.uses ? step.uses.replace(/^.*\/|@.*$/g, '') : commandOf(step).split('\n'),
  );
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
  assert.deepEqual([Object.keys(byHand.inputs), more], [['variant', 'series'], {}]);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  // A job with rights of its own would not have these.
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job.permissions, undefined, name);
  }
});

test('every job takes the commit of its run and the version of Node.js that the project names', () => {
  for (const [name, { steps }] of Object.entries(others)) {
    const settings = (action) =>
      steps.filter((step) => usesAction(step, action)).map((step) => step.with ?? {});
    // Another commit or another repository can be named only in the settings of the action.
    const [{ ref, repository, path }, ...again] = settings('checkout');
    assert.deepEqual([ref, repository, path, again], [undefined, undefined, undefined, []], name);
    const [{ cache, ...node }, ...more] = settings('setup-node');
    assert.deepEqual([node, more], [{ 'node-version-file': '.node-version' }, []], name);
    assert.ok([undefined, 'npm'].includes(cache), name);
  }
});

test('the commands that the jobs run by their names do what the jobs count on', () => {
  const expected = {
    lint: 'eslint .',
    'lint:styles': 'stylelint "src/**/*.css" "e2e/**/*.css"',
    'format:check': 'prettier --check .',
    'api:types': 'openapi-ts',
    build: 'tsc -b && vite build',
    test: 'vitest run --coverage',
    'test:e2e': 'playwright test',
    'test:mutation': 'stryker run',
    'libraries:licences':
      'node --test scripts/licences.test.mjs && node scripts/check-licences.mjs',
    'libraries:audit': 'npm audit --audit-level=critical',
  };
  const runs = Object.values(jobs).flatMap(({ steps }) => steps.map(commandOf));
  const named = runs.flatMap((run) =>
    [...run.matchAll(/\bnpm run (?:-\S+ )*([\w:-]+)/g)].map(([, name]) => name),
  );
  assert.deepEqual([...new Set(named)].toSorted(), Object.keys(expected).toSorted());
  for (const [name, command] of Object.entries(expected)) {
    assert.equal(scripts[name], command, name);
  }
});

test('every end-to-end test runs once in three browsers and two window sizes, on the saved site only where the pipeline says that it is saved', async (t) => {
  const names = ['CI', 'SITE_IS_SAVED'];
  const usual = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  // A name without a value is not set at all, as on a computer: an empty one is something else.
  const setOnly = (values) => {
    for (const name of names) {
      delete process.env[name];
      Object.assign(process.env, values[name] !== undefined && { [name]: values[name] });
    }
  };
  t.after(() => setOnly(usual));
  assert.equal(scripts.preview, 'vite preview');
  const serve = 'npm run preview -- --port 4173 --strictPort';
  const build = `npm run build && ${serve}`;
  const url = 'http://localhost:4173';
  const table = 'matrix.spec.ts';
  const phone = { width: 360, height: 740 };
  const computer = { width: 1280, height: 800 };
  for (const [values, command] of [
    // The step that runs a part of the tests on GitHub.
    [{ CI: 'true', SITE_IS_SAVED: 'true' }, serve],
    [{ SITE_IS_SAVED: 'true' }, serve],
    [{}, build],
    [{ CI: 'true' }, build],
    [{ CI: 'false' }, build],
    [{ CI: 'true', SITE_IS_SAVED: '' }, build],
    [{ SITE_IS_SAVED: 'false' }, build],
  ]) {
    setOnly(values);
    const row = JSON.stringify(values);
    // The settings are read anew for every address.
    const { default: config } = await import(`../playwright.config.ts?${encodeURIComponent(row)}`);
    const { projects, webServer, use, outputDir, reporter, ...rules } = config;
    assert.deepEqual(webServer[0], { command, url, reuseExistingServer: false }, row);
    assert.equal(use.baseURL, url, row);
    assert.ok(outputDir && reporter, row);
    // Any other setting could leave tests out or hide a failure: retries, grep, testMatch, maxFailures.
    assert.deepEqual(
      Object.entries(rules),
      [
        ['testDir', 'e2e'],
        ['fullyParallel', true],
        ['forbidOnly', Boolean(values.CI)],
      ],
      row,
    );
    assert.deepEqual(
      projects.map(({ use: { browserName, viewport }, ...rest }) => [browserName, viewport, rest]),
      [
        // The table of the actions and the events tests the logic, so one browser is enough for it.
        ['chromium', phone, { name: 'chromium-phone', testIgnore: [] }],
        ['chromium', computer, { name: 'chromium-computer', testIgnore: table }],
        ['firefox', phone, { name: 'firefox-phone', testIgnore: table }],
        ['firefox', computer, { name: 'firefox-computer', testIgnore: table }],
        ['webkit', phone, { name: 'webkit-phone', testIgnore: table }],
        ['webkit', computer, { name: 'webkit-computer', testIgnore: table }],
      ],
      row,
    );
  }
});

test('the coverage and the mutation tests fail below 80 %', async () => {
  const { default: config } = await import('../vite.config.ts');
  const { coverage, setupFiles, environment, reporters, outputFile, ...tests } = config.test;
  const { include, exclude, thresholds: least } = coverage;
  assert.ok(least.lines >= 80);
  // A file that is left out here is not seen in the share, and a test that is left out does not run.
  assert.deepEqual(include, ['src/**/*.{ts,tsx}']);
  assert.deepEqual(exclude, ['src/main.tsx', 'src/**/*.test.{ts,tsx}', 'src/shared/testing/**']);
  // Any other setting could leave tests out too: exclude, dir, testNamePattern, projects.
  assert.deepEqual(tests, { include: ['src/**/*.test.{ts,tsx}'], testTimeout: 10_000 });
  assert.ok(setupFiles && environment && reporters && outputFile);
  // Vitest looks for its settings by these names, and another file would take the place of vite.config.ts.
  assert.deepEqual(
    readdirSync('.').filter((name) => /^vite(st)?\.config\.[cm]?[jt]s$/.test(name)),
    ['vite.config.ts'],
  );
  const { thresholds } = JSON.parse(readFileSync('stryker.config.json', 'utf8'));
  assert.ok(thresholds.break >= 80);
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

test('every job waits for its own ones, and the parts do not stop each other', () => {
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
  const parts = { 'e2e-parts': 6, 'mutation-parts': 11 };
  for (const [name, { strategy }] of Object.entries(jobs)) {
    const part =
      name === 'mutation-parts'
        ? "${{ fromJSON(inputs.variant == 'b' && '[1, 2, 3, 4, 5, 6, 7, 8]' || '[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]') }}"
        : Array.from({ length: parts[name] ?? 0 }, (_, index) => index + 1);
    const divided = { 'fail-fast': false, matrix: { part } };
    assert.deepEqual(strategy, parts[name] ? divided : undefined, name);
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
  assert.deepEqual([workflow.defaults, workflow.env], [undefined, undefined]);
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job['continue-on-error'], undefined, name);
    assert.deepEqual([job.defaults, job.env], [undefined, undefined], name);
    for (const step of job.steps) {
      assert.equal(step['continue-on-error'], undefined, step.name);
      assert.deepEqual([step.shell, step['working-directory']], [undefined, undefined], step.name);
      // A variable can change what a command does, for example what npm audit leaves out.
      const named = /write-summary\.mjs|--shard=|\$RESULTS/.test(commandOf(step));
      assert.equal(step.env !== undefined, named, step.name);
    }
    // What tells about a failure runs after a failure too. The site is saved only when it is built, the packages of the browsers when they have changed.
    for (const step of job.steps) {
      const run = commandOf(step);
      const tells =
        (usesAction(step, 'upload-artifact') && name !== 'build') ||
        run.startsWith('node scripts/write-summary.mjs ') ||
        run.startsWith('test "${{ needs.');
      const more = ['npm run lint:styles', 'npm run format:check'].includes(run);
      const style = "!cancelled() && steps.install.outcome == 'success'";
      const changed = 'steps.browsers.outputs.key != steps.packages.outputs.cache-matched-key';
      const saves = usesAction(step, 'cache/save') ? changed : undefined;
      const wanted = tells ? 'always()' : more ? style : saves;
      assert.equal(conditionOf(step), wanted, `${name}: ${step.name}`);
    }
  }
  // The checks of the style ask for the outcome of this step.
  const { steps } = jobs.style;
  assert.deepEqual(steps.filter(({ id }) => id === 'install').map(commandOf), ['npm ci']);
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
    build: [{ name: 'site', path: 'dist', 'include-hidden-files': true, ...strict }],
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
  // The browsers open the very files that the site in the image is compared with.
  const site = [{ name: 'site', path: 'dist' }];
  assert.deepEqual(using('download-artifact'), {
    'e2e-parts': site,
    image: site,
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
      'download-artifact',
      'cache',
      'restore',
      [
        'mkdir -p ~/.cache/browser-packages',
        'sudo cp -rT ~/.cache/browser-packages /var/cache/apt/archives',
        'npx playwright install --with-deps chromium firefox webkit',
        'sudo apt-get autoclean',
        'rm -rf ~/.cache/browser-packages/*',
        "find /var/cache/apt/archives -maxdepth 1 -name '*.deb' -exec cp -t ~/.cache/browser-packages {} +",
        'names=$(ls ~/.cache/browser-packages)',
        'sum=$(sha256sum <<< "$names")',
        'echo "key=browser-packages-${sum:0:16}" >> "$GITHUB_OUTPUT"',
        'du -sh ~/.cache/browser-packages',
      ],
      'save',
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
      [`node scripts/mutation-part.mjs ${part} ${parts} \${{ inputs.variant }}`],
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
      ['docker build --tag ilp-frontend:check .'],
      'download-artifact',
      ['node scripts/check-image.mjs ilp-frontend:check dist'],
      summary('image'),
    ],
  };
  assert.deepEqual(Object.keys(others).toSorted(), Object.keys(expected).toSorted());
  for (const [name, steps] of Object.entries(expected)) {
    assert.deepEqual(stepsOf(jobs[name]), steps, name);
  }
  // Without these the parts have no report to join, the image can hang for hours, and any vulnerability or none fails the run.
  const [shard] = jobs['e2e-parts'].steps.filter(({ run }) => run?.includes('--shard='));
  assert.deepEqual(shard.env, {
    PLAYWRIGHT_BLOB_OUTPUT_DIR: 'reports/e2e-blob',
    SITE_IS_SAVED: 'true',
  });
  assert.equal(jobs.image['timeout-minutes'], 15);
});

test('the browsers and their system packages come from the earlier runs, and packages that have changed are saved again', () => {
  const { steps } = jobs['e2e-parts'];
  const [browsers, packages, install, save] = steps.slice(
    steps.findIndex((step) => usesAction(step, 'cache')),
  );
  assert.deepEqual(browsers.with, {
    path: '~/.cache/ms-playwright',
    key: "playwright-${{ hashFiles('package-lock.json') }}",
  });
  const path = '~/.cache/browser-packages';
  assert.deepEqual(packages.with, {
    path,
    key: 'browser-packages-',
    'restore-keys': 'browser-packages-',
  });
  assert.deepEqual([packages.id, install.id], ['packages', 'browsers']);
  assert.deepEqual(save.with, { path, key: '${{ steps.browsers.outputs.key }}' });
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
    const summary = steps.find((step) => commandOf(step).includes(`write-summary.mjs ${name} `));
    const wanted = Object.entries(writers).map(([key, command]) => {
      const matches = (step) =>
        commandOf(step).split('\n')[0] === command || commandOf(step).startsWith(`${command} `);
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

test('the logs of every run and the message about it go through the jobs of ilp-backend, which get two keys and may only read', () => {
  const { jobs: called, ...rest } = load(readFileSync('.github/workflows/send-logs.yml', 'utf8'));
  assert.deepEqual(rest, {
    name: 'Send the logs',
    on: { workflow_run: { workflows: [workflow.name], types: ['completed'] } },
    permissions: { actions: 'read', contents: 'read' },
  });
  assert.deepEqual(called, {
    send: {
      name: 'Logs and messages',
      uses: 'samitova-ekaterina/ilp-backend/.github/workflows/send-logs.yml@develop',
      secrets: {
        GRAFANA_LOGS_KEY: '${{ secrets.GRAFANA_LOGS_KEY }}',
        TEAMS_WEBHOOK_URL: '${{ secrets.TEAMS_WEBHOOK_URL }}',
      },
    },
  });
});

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
