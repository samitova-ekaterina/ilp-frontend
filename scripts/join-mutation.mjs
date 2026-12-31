// Joins the reports of the parts of the mutation tests and checks the threshold: node scripts/join-mutation.mjs
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { readJson } from './json.mjs';
import { joinReports, reaches, score } from './mutation.mjs';

const folder = 'reports/mutation';
// The report of an earlier run would look like the result of this one.
rmSync(`${folder}/mutation.json`, { force: true });
const settings = readJson(readFileSync('stryker.config.json', 'utf8'));
// When every part has failed early there is no folder; the join then names all the files as missing.
const reports = (existsSync(folder) ? readdirSync(folder) : [])
  .filter((name) => /^part-\d+\.json$/.test(name))
  // By the number: the place in this list is the number of the part in the joined report, and as a text 10 comes before 2.
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  .map((name) => readJson(readFileSync(`${folder}/${name}`, 'utf8')));
const joined = joinReports(reports, settings);

const least = settings.thresholds.break;
// A report that cannot be counted is not saved as the whole one.
const detected = score(joined);
writeFileSync(`${folder}/mutation.json`, JSON.stringify(joined));
console.log(
  `The tests noticed ${detected.toFixed(2)} % of the changes; at least ${least} % is expected.`,
);
if (!reaches(detected, least)) {
  process.exitCode = 1;
}
// For the comparison: the time of every file, and the machine of its part. A change that broke the run has no time.
for (const [name, { mutants }] of Object.entries(joined.files)) {
  const [part] = mutants[0].id.split('-');
  const machine = `${folder}/machine-${part}.txt`;
  const known = mutants.filter(({ duration }) => typeof duration === 'number');
  const time = (some) => Math.round(some.reduce((sum, { duration }) => sum + duration, 0));
  // A static change is tried with all the tests, because it is made while the file is loaded.
  const loaded = known.filter((mutant) => mutant.static);
  const words = existsSync(machine) ? readFileSync(machine, 'utf8') : 'unknown';
  console.log(
    `TIME part=${part} file=${name} ms=${time(known)} changes=${mutants.length} untimed=${mutants.length - known.length} static=${loaded.length} staticMs=${time(loaded)} machine=${words}`,
  );
}
