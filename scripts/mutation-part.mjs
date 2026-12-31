// Writes the settings of one part of the mutation tests: node scripts/mutation-part.mjs <part> <parts>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readJson } from './json.mjs';
import { partSettings } from './mutation.mjs';

const [part, parts] = process.argv.slice(2).map(Number);
if (!(Number.isInteger(parts) && Number.isInteger(part) && part >= 1 && part <= parts)) {
  throw new Error('The number of the part and the number of all the parts are expected.');
}
const settings = readJson(readFileSync('stryker.config.json', 'utf8'));
mkdirSync('reports', { recursive: true });
writeFileSync(
  'reports/stryker-part.json',
  JSON.stringify(partSettings(settings, { part, parts }), null, 2),
);
console.log(
  `Part ${part} of ${parts}: it tests the changes whose number divided by ${parts} leaves ${part - 1}.`,
);
