import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { asCSV, init } from 'license-checker-rseidelsohn';
import { ALLOWED, isAllowed } from './licences.mjs';

const REPORT = 'reports/licences/licences.csv';

// Only the libraries that go into the application are read; the build and check tools are not.
const options = { start: '.', production: true, excludePrivatePackages: true };

init(options, (error, libraries) => {
  if (error) {
    throw error;
  }
  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, asCSV(libraries));

  const refused = Object.entries(libraries).filter(
    ([, library]) => ![library.licenses].flat().every(isAllowed),
  );
  for (const [name, library] of refused) {
    console.error(`${name}: the licence "${library.licenses}" is not in the allowed list.`);
  }
  if (refused.length > 0) {
    console.error(`Allowed licences: ${ALLOWED.join(', ')}.`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `The licences of ${Object.keys(libraries).length} libraries are in the allowed list; the list is in ${REPORT}.`,
  );
});
