// How many times each test stands in a JSON report of Playwright: the list of the tests and the report of a run look alike.
export function countEach(report) {
  const counts = new Map();
  for (const root of report.suites) {
    const visit = (suite, groups) => {
      for (const { file, title, tests } of suite.specs ?? []) {
        for (const { projectName } of tests) {
          // Two files can take one test from a third: the file that runs it is known only to the upper suite.
          const test = JSON.stringify([projectName, root.file, file, groups, title]);
          counts.set(test, (counts.get(test) ?? 0) + 1);
        }
      }
      for (const group of suite.suites ?? []) {
        visit(group, [...groups, group.title]);
      }
    };
    visit(root, []);
  }
  return counts;
}

// One line for every test that was lost, repeated or not expected.
export function unlike(listed, reported) {
  return [...new Set([...listed.keys(), ...reported.keys()])]
    .filter((test) => listed.get(test) !== reported.get(test))
    .map(
      (test) => `${test}: ${listed.get(test) ?? 0} expected, ${reported.get(test) ?? 0} reported`,
    );
}
