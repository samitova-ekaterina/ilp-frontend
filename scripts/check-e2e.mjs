// Checks that a run holds every end-to-end test once, and that its two reports agree:
// node scripts/check-e2e.mjs <list in JSON> <report of the run in JSON> <report of the run in JUnit>
import { readFileSync } from 'node:fs';
import { countEach, countOutcomes, unlike } from './e2e-parts.mjs';
import { readJson } from './json.mjs';
import { countTests } from './summary.mjs';

const [list, run, junit] = process.argv.slice(2).map((file) => readFileSync(file, 'utf8'));
const result = readJson(run);
const [listed, reported] = [readJson(list), result].map((report) => countEach(report));
if (listed.size === 0) {
  throw new Error('The list of the end-to-end tests is empty.');
}
const differences = unlike(listed, reported);
if (differences.length > 0) {
  throw new Error(`The parts do not make the whole:\n${differences.join('\n')}`);
}
// The summary of the run is made from the JUnit report.
const told = JSON.stringify(countTests(junit));
const seen = JSON.stringify(countOutcomes(result));
if (told !== seen) {
  throw new Error(`The two reports of the run differ: ${told} in JUnit and ${seen} in JSON.`);
}
console.log(`All ${listed.size} end-to-end tests are in the report, each of them once.`);
