import { existsSync, readFileSync } from 'node:fs';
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

// A job that failed early has no report, and a tool that failed can leave one without numbers.
// The row says so, and the other rows of the table are still written. A report that is there and cannot be read fails the job, and so
// does one that is missing though the step that writes it has passed: REPORTED is the outcome of that step.
function read(file, toText) {
  if (!existsSync(file)) {
    if (outcome(process.env.REPORTED) === 'passed') {
      console.error(`${file}: it is missing, though the step that writes it has passed.`);
      process.exitCode = 1;
    }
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

function tests(file) {
  return read(file, (xml) => {
    const { passed, failed, skipped } = countTests(xml);
    return `${passed} passed, ${failed} failed, ${skipped} skipped`;
  });
}

const PARTS = {
  style: () => [
    ['Code: ESLint', outcome(process.env.ESLINT)],
    ['Style files: Stylelint', outcome(process.env.STYLELINT)],
    ['Format: Prettier', outcome(process.env.PRETTIER)],
  ],
  tests: () => [
    ['Component tests', tests('reports/tests/junit.xml')],
    [
      'Coverage of lines',
      read(
        'reports/coverage/coverage-summary.json',
        (json) => `${lineCoverage(JSON.parse(json))} %`,
      ),
    ],
  ],
  e2e: () => [
    // The numbers below leave a part without a report out, so the row above them says it.
    ['All the parts of the end-to-end tests', outcome(process.env.PARTS)],
    ['End-to-end tests with the accessibility check', tests('reports/tests/junit-e2e.xml')],
  ],
  mutation: () => [
    [
      'Mutants detected by the tests',
      read('reports/mutation/mutation.json', (json) => {
        const { detected, total } = countMutants(JSON.parse(json));
        return `${detected} of ${total}`;
      }),
    ],
  ],
  image: () => [
    ['Image build', outcome(process.env.BUILD)],
    ['The site and /api from the image', outcome(process.env.CHECK)],
  ],
  libraries: () => [
    ['Licences of the libraries', outcome(process.env.LICENCES)],
    [
      'Known vulnerabilities',
      read('reports/audit/audit.json', (json) => {
        const { packages, critical, high, moderate, low } = countVulnerabilities(JSON.parse(json));
        return `${packages} packages checked: ${critical} critical, ${high} high, ${moderate} moderate, ${low} low`;
      }),
    ],
  ],
};

const part = PARTS[process.argv[2]];
if (!part) {
  throw new Error(
    `Unknown part of the summary: one of ${Object.keys(PARTS).join(', ')} is expected.`,
  );
}
console.log(table(part()));
