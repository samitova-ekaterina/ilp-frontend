// Writes the settings of one part of the mutation tests: node scripts/mutation-part.mjs <part> <parts>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { readJson } from './json.mjs';
import { partSettings, shareOut } from './mutation.mjs';

const [part, parts] = process.argv.slice(2, 4).map(Number);
const variant = process.argv[4] ?? 'a';
if (!(Number.isInteger(parts) && Number.isInteger(part) && part >= 1 && part <= parts)) {
  throw new Error('The number of the part and the number of all the parts are expected.');
}
const settings = readJson(readFileSync('stryker.config.json', 'utf8'));
// The variants b and c take the ready groups of the comparison; a divides the files by their length, as develop does.
const groups =
  variant === 'a'
    ? shareOut(settings.mutate, (file) => readFileSync(file).length, parts)
    : readJson(readFileSync('scripts/compared-parts.json', 'utf8'))[variant];
if (groups?.length !== parts) {
  throw new Error(`The variant ${variant} has ${groups?.length} parts, not ${parts}.`);
}
const files = groups[part - 1];
mkdirSync('reports/mutation', { recursive: true });
// The machines of GitHub differ in speed, so the comparison has to know which one a part had.
writeFileSync(`reports/mutation/machine-${part}.txt`, `${cpus().length} x ${cpus()[0]?.model}`);
writeFileSync(
  'reports/stryker-part.json',
  JSON.stringify(partSettings(settings, files, part), null, 2),
);
console.log(`Part ${part} of ${parts}:\n${files.join('\n')}`);
