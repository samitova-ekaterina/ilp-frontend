// The numbers of a JUnit report: every <testsuite> element carries its own counts.
export function countTests(xml) {
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  for (const [suite] of xml.matchAll(/<testsuite\b[^>]*>/g)) {
    const number = (name) => Number(new RegExp(`\\s${name}="(\\d+)"`).exec(suite)?.[1] ?? 0);
    tests += number('tests');
    failed += number('failures') + number('errors');
    skipped += number('skipped');
  }
  return { passed: tests - failed - skipped, failed, skipped };
}

export function lineCoverage(coverage) {
  return coverage.total.lines.pct;
}

// Counted as Stryker counts its score: a mutant that could not be built or was ignored is left out.
export function countMutants(report) {
  const statuses = Object.values(report.files).flatMap((file) =>
    file.mutants.map((mutant) => mutant.status),
  );
  const detected = statuses.filter((status) => ['Killed', 'Timeout'].includes(status)).length;
  const missed = statuses.filter((status) => ['Survived', 'NoCoverage'].includes(status)).length;
  return { detected, total: detected + missed };
}

export function countVulnerabilities(audit) {
  const { critical, high, moderate, low } = audit.metadata.vulnerabilities;
  return { packages: audit.metadata.dependencies.total, critical, high, moderate, low };
}

// The words GitHub uses for the outcome of a step, turned into the words of the summary.
export function outcome(step) {
  return { success: 'passed', failure: 'failed' }[step] ?? 'not run';
}

export function table(rows) {
  return [
    '| Check | Result |',
    '| --- | --- |',
    ...rows.map(([check, result]) => `| ${check} | ${result} |`),
  ].join('\n');
}
