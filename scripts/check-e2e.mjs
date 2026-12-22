// Checks that the joined report holds every end-to-end test once: node scripts/check-e2e.mjs <list of the tests in JSON>
import { readFileSync } from 'node:fs';
import { listedTests, reportedTests, unlike } from './e2e-parts.mjs';

const listed = listedTests(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const reported = reportedTests(readFileSync('reports/tests/junit-e2e.xml', 'utf8'));
const differences = unlike(listed, reported);
if (differences.length > 0) {
  throw new Error(`The parts do not make the whole:\n${differences.join('\n')}`);
}
const total = [...listed.values()].reduce((sum, count) => sum + count, 0);
console.log(`All ${total} end-to-end tests are in the report, each of them once.`);
