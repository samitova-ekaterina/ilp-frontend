import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { asCSV, init } from 'license-checker-rseidelsohn';
import { readJson } from './json.mjs';
import { ALLOWED, FONT_LICENCE, isAllowed } from './licences.mjs';

const REPORT = 'reports/licences/licences.csv';

// Only the libraries that go into the application are read; the build and check tools are not.
const options = { start: '.', production: true };

init(options, (error, libraries) => {
  if (error) {
    throw error;
  }
  // The project itself is not a library; every other package is checked, also one marked as private.
  const project = readJson(readFileSync('package.json', 'utf8'));
  delete libraries[`${project.name}@${project.version}`];

  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, asCSV(libraries));

  const refused = Object.entries(libraries).filter(
    ([name, library]) =>
      library.private || ![library.licenses].flat().every((licence) => isAllowed(licence, name)),
  );
  for (const [name, library] of refused) {
    console.error(
      library.private
        ? `${name}: the package is marked as private, so its licence has to be read by a developer.`
        : `${name}: the licence "${library.licenses}" is not in the allowed list.`,
    );
  }
  if (refused.length > 0) {
    console.error(
      `Allowed licences: ${ALLOWED.join(', ')}; ${FONT_LICENCE} for the fonts of Fontsource only.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `The licences of ${Object.keys(libraries).length} libraries are in the allowed list; the list is in ${REPORT}.`,
  );
});
