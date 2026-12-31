// Joins the reports of the parts of the mutation tests, makes their page and checks the threshold: node scripts/join-mutation.mjs
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { readJson } from './json.mjs';
import { joinReports, reaches, score, wholePage, withoutResult } from './mutation.mjs';

const folder = 'reports/mutation';
const parts = 'reports/mutation-parts';
// The report of an earlier run would look like the result of this one.
rmSync(folder, { recursive: true, force: true });
const settings = readJson(readFileSync('stryker.config.json', 'utf8'));
// When every part has failed early there is no folder; the join then names all the files as missing.
const names = (existsSync(parts) ? readdirSync(parts) : [])
  .filter((name) => /^part-\d+\.json$/.test(name))
  // By the number: as a text 10 comes before 2.
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const read = (name) => readFileSync(`${parts}/${name}`, 'utf8');
const joined = joinReports(
  names.map((name) => [name, readJson(read(name))]),
  settings,
);

const least = settings.thresholds.break;
// A report that cannot be counted or shown is not saved as the whole one.
const detected = score(joined);
const page = wholePage(
  names.map((name) => read(name.replace('.json', '.html'))),
  joined,
);
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/mutation.json`, JSON.stringify(joined));
writeFileSync(`${folder}/index.html`, page);
console.log(
  `The tests noticed ${detected.toFixed(2)} % of the changes; at least ${least} % is expected.`,
);
const { stopped, all } = withoutResult(joined);
console.log(
  `${stopped} of the ${all} changes stopped the run of the tests itself and have no result; at most 1 % is allowed.`,
);
if (!reaches(detected, least) || stopped > all / 100) {
  process.exitCode = 1;
}
