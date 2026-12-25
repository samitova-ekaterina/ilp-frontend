// Writes the settings of one part of the mutation tests: node scripts/mutation-part.mjs <part> <parts>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readJson } from './json.mjs';
import { partSettings, shareOut } from './mutation.mjs';

const [part, parts] = process.argv.slice(2).map(Number);
if (!(Number.isInteger(parts) && Number.isInteger(part) && part >= 1 && part <= parts)) {
  throw new Error('The number of the part and the number of all the parts are expected.');
}
const settings = readJson(readFileSync('stryker.config.json', 'utf8'));
// A name that is not a file, such as a pattern, stops the run here: its length cannot be read.
const files = shareOut(settings.mutate, (file) => readFileSync(file).length, parts)[part - 1];
mkdirSync('reports/mutation', { recursive: true });
writeFileSync(
  'reports/stryker-part.json',
  JSON.stringify(partSettings(settings, files, part), null, 2),
);
console.log(`Part ${part} of ${parts}:\n${files.join('\n')}`);
