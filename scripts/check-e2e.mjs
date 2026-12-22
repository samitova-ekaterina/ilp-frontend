// Checks that a run holds every end-to-end test once: node scripts/check-e2e.mjs <list in JSON> <report of the run in JSON>
import { readFileSync } from 'node:fs';
import { countEach, unlike } from './e2e-parts.mjs';

const [listed, reported] = process.argv
  .slice(2)
  .map((file) => countEach(JSON.parse(readFileSync(file, 'utf8'))));
if (listed.size === 0) {
  throw new Error('The list of the end-to-end tests is empty.');
}
const differences = unlike(listed, reported);
if (differences.length > 0) {
  throw new Error(`The parts do not make the whole:\n${differences.join('\n')}`);
}
console.log(`All ${listed.size} end-to-end tests are in the report, each of them once.`);
