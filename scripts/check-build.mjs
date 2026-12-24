// Checks the site that Vite has just built, see checkSite in scripts/build.mjs: node scripts/check-build.mjs <folder>
import { checkSite } from './build.mjs';
import { filesOf } from './image.mjs';

const [folder] = process.argv.slice(2);
if (!folder) {
  throw new Error('The folder is not named: node scripts/check-build.mjs <folder>');
}
const files = filesOf(folder);
const checked = checkSite(files);
console.log(`The build is whole: ${Object.keys(files).length} files, ${checked} addresses.`);
