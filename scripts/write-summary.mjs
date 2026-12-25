import { existsSync, readFileSync, statSync } from 'node:fs';
import { readJson } from './json.mjs';
import {
  countMutants,
  countPackages,
  countTests,
  countVulnerabilities,
  lineCoverage,
  outcome,
  table,
} from './summary.mjs';

const NO_REPORT = 'no report';
const UNREADABLE = 'report unreadable';

const { PARTS: E2E_PARTS, CHECKED, LICENCES, REPORTED } = process.env;

const lost = [];

/** A file that a step writes must be there, with something in it, once the step has passed; the job fails without it. */
function needed(step, ...files) {
  if (outcome(step) === 'passed') {
    const isWritten = (file) =>
      existsSync(file) && statSync(file).isFile() && statSync(file).size > 0;
    lost.push(...files.filter((file) => !isWritten(file)));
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

/** The parts that the joined report was made from: the join puts the number of the part before the number of a change. */
const mutationParts = new Set();

/** The reports and the pages of the parts are saved beside the joined one; both files of a part can get lost together. */
function mutationFiles() {
  return [...mutationParts].flatMap((part) =>
    ['json', 'html'].map((form) => `reports/mutation/part-${part}.${form}`),
  );
}

function tests(file) {
  return read(file, (xml) => {
    const { passed, failed, skipped } = countTests(xml);
    return `${passed} passed, ${failed} failed, ${skipped} skipped`;
  });
}

/** Without the comparison with the list of the tests and with the other report the numbers are not a result yet. */
function endToEnd() {
  const text = tests('reports/tests/junit-e2e.xml');
  return outcome(CHECKED) === 'passed' || [NO_REPORT, UNREADABLE].includes(text)
    ? text
    : `${text}; not confirmed`;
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
    ['End-to-end tests with the accessibility check', endToEnd()],
    ['Every end-to-end test once, and the same numbers in both reports', outcome(CHECKED)],
  ],
  mutation: () => [
    [
      'Mutants detected by the tests',
      read('reports/mutation/mutation.json', (json) => {
        const report = readJson(json);
        const { detected, total } = countMutants(report);
        for (const { id } of Object.values(report.files).flatMap(({ mutants }) => mutants)) {
          const [, part] = /^(\d+)-/.exec(id) ?? [];
          if (!part) {
            throw new Error(`The change ${id} belongs to no part.`);
          }
          mutationParts.add(part);
        }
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
        const locked = countPackages(readJson(readFileSync('package-lock.json', 'utf8')));
        if (packages !== locked) {
          throw new Error(
            `${packages} packages were checked, and package-lock.json names ${locked}.`,
          );
        }
        return `${packages} packages checked: ${critical} critical, ${high} high, ${moderate} moderate, ${low} low, ${info} info`;
      }),
    ],
  ],
};

// The pages and the list that people open; the files that the tables are made from are looked for when they are read.
const FILES = {
  tests: () => needed(REPORTED, 'reports/coverage/index.html'),
  e2e: () => needed(REPORTED, 'reports/e2e/index.html'),
  mutation: () => needed(REPORTED, ...mutationFiles()),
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
