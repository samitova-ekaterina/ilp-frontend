// Checks the site that Vite has just built, see checkSite in scripts/build.mjs: node scripts/check-build.mjs <folder>
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkSite } from './build.mjs';
import { filesOf } from './image.mjs';
import { readJson } from './json.mjs';

/** The list of its files that Vite writes with --manifest. It serves this check and is not a part of the site. */
const LIST = '/.vite/manifest.json';

const [folder] = process.argv.slice(2);
if (!folder) {
  throw new Error('The folder is not named: node scripts/check-build.mjs <folder>');
}
const { [LIST]: list, ...files } = filesOf(folder);
if (!list) {
  throw new Error('Vite wrote no list of its files: run npm run build.');
}
const checked = checkSite(files, readJson(list.toString()));
// On Windows another program may hold the file for a moment.
rmSync(join(folder, '.vite'), { recursive: true, maxRetries: 5 });
console.log(`The build is whole: ${Object.keys(files).length} files, ${checked} addresses.`);
