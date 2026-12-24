import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { readJson } from './json.mjs';
import {
  countMutants,
  countTests,
  countVulnerabilities,
  lineCoverage,
  outcome,
  table,
} from './summary.mjs';

const NO_REPORT = 'no report';
const UNREADABLE = 'report unreadable';

const { PARTS: E2E_PARTS, LICENCES, REPORTED } = process.env;

const lost = [];

/** A file that a step writes must be there, with something in it, once the step has passed; the job fails without it. */
function needed(step, ...files) {
  if (outcome(step) === 'passed') {
    lost.push(...files.filter((file) => !existsSync(file) || statSync(file).size === 0));
  }
}

// A job that failed early has no report, and a tool that failed can leave one without numbers. The row says so, and the other rows of the
// table are still written. A report that is there and cannot be read fails the job. REPORTED is the outcome of the step that writes it.
function read(file, toText) {
  needed(REPORTED, file);
  if (!existsSync(file)) {
    return NO_REPORT;
  }
  try {
    return toText(readFileSync(file, 'utf8'));
  } catch (failure) {
    console.error(`${file}: ${failure.message}`);
    process.exitCode = 1;
    return UNREADABLE;
  }
}

/** The pages to read of the mutation tests: one for each report of a part. */
function mutationPages() {
  const folder = 'reports/mutation';
  const parts = existsSync(folder) ? readdirSync(folder) : [];
  return parts
    .filter((name) => /^part-\d+\.json$/.test(name))
    .map((name) => `${folder}/${name.replace('.json', '.html')}`);
}

function tests(file) {
  return read(file, (xml) => {
    const { passed, failed, skipped } = countTests(xml);
    return `${passed} passed, ${failed} failed, ${skipped} skipped`;
  });
}

const TABLES = {
  style: () => [
    ['Code: ESLint', outcome(process.env.ESLINT)],
    ['Style files: Stylelint', outcome(process.env.STYLELINT)],
    ['Format: Prettier', outcome(process.env.PRETTIER)],
  ],
  tests: () => [
    ['Component tests', tests('reports/tests/junit.xml')],
    [
      'Coverage of lines',
      read('reports/coverage/coverage-summary.json', (json) => `${lineCoverage(readJson(json))} %`),
    ],
  ],
  e2e: () => [
    // The numbers below leave a part without a report out, so the row above them says it.
    ['All the parts of the end-to-end tests', outcome(E2E_PARTS)],
    ['End-to-end tests with the accessibility check', tests('reports/tests/junit-e2e.xml')],
  ],
  mutation: () => [
    [
      'Mutants detected by the tests',
      read('reports/mutation/mutation.json', (json) => {
        const { detected, total } = countMutants(readJson(json));
        return `${detected} of ${total}`;
      }),
    ],
  ],
  image: () => [
    ['Image build', outcome(process.env.BUILD)],
    ['The site and /api from the image', outcome(process.env.CHECK)],
  ],
  libraries: () => [
    ['Licences of the libraries', outcome(LICENCES)],
    [
      'Known vulnerabilities',
      read('reports/audit/audit.json', (json) => {
        const { packages, critical, high, moderate, low, info } = countVulnerabilities(
          readJson(json),
        );
        return `${packages} packages checked: ${critical} critical, ${high} high, ${moderate} moderate, ${low} low, ${info} info`;
      }),
    ],
  ],
};

// The pages and the list that people open; the files that the tables are made from are looked for when they are read.
const FILES = {
  tests: () => needed(REPORTED, 'reports/coverage/index.html'),
  e2e: () => needed(REPORTED, 'reports/e2e/index.html'),
  mutation: () => needed(REPORTED, ...mutationPages()),
  libraries: () => needed(LICENCES, 'reports/licences/licences.csv'),
};

const part = TABLES[process.argv[2]];
if (!part) {
  throw new Error(
    `Unknown part of the summary: one of ${Object.keys(TABLES).join(', ')} is expected.`,
  );
}
const rows = part();
FILES[process.argv[2]]?.();
if (lost.length > 0) {
  rows.push(['Reports that are missing or empty', lost.join(', ')]);
  console.error(`The steps have passed, but these files are missing or empty: ${lost.join(', ')}.`);
  process.exitCode = 1;
}
console.log(table(rows));
