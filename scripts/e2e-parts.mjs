// The tests of each file in each browser and window size, counted in the list that Playwright makes.
export function listedTests(list) {
  const counts = new Map();
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const { projectName } of spec.tests) {
        add(counts, `${projectName}, ${spec.file}`, 1);
      }
    }
    (suite.suites ?? []).forEach(visit);
  };
  list.suites.forEach(visit);
  if (counts.size === 0) {
    throw new Error('The list of the end-to-end tests is empty.');
  }
  return counts;
}

// The same count in a JUnit report: there a suite is one file in one browser and window size.
export function reportedTests(xml) {
  const counts = new Map();
  for (const [suite] of xml.matchAll(/<testsuite\b[^>]*>/g)) {
    const value = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(suite)?.[1];
    add(counts, `${value('hostname')}, ${value('name')}`, Number(value('tests')));
  }
  return counts;
}

// One line for every file whose tests were lost, run twice or not expected.
export function unlike(listed, reported) {
  return [...new Set([...listed.keys(), ...reported.keys()])]
    .filter((key) => listed.get(key) !== reported.get(key))
    .map((key) => `${key}: ${listed.get(key) ?? 0} expected, ${reported.get(key) ?? 0} reported`);
}

function add(counts, key, count) {
  counts.set(key, (counts.get(key) ?? 0) + count);
}
