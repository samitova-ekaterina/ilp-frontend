// An answer of a success may still be another one: without a body, or of a server on the way. The page then tells that
// the reading has failed, and is not drawn from what has not come. Only what it cannot do without is looked at.
const fieldsOf = (value: unknown) => (value ?? {}) as Record<string, unknown>;

export function isAMaterial(_status: number, body: unknown): boolean {
  const { id, status } = fieldsOf(body);
  return typeof id === 'string' && typeof status === 'string';
}

export function isAPageOfMaterials(status: number, body: unknown): boolean {
  const { content, page } = fieldsOf(body);
  const { number, totalPages } = fieldsOf(page);
  return (
    Array.isArray(content) &&
    content.every((material) => isAMaterial(status, material)) &&
    typeof number === 'number' &&
    typeof totalPages === 'number'
  );
}

export function areLevelCounts(_status: number, body: unknown): boolean {
  return (
    Array.isArray(body) &&
    body.every((counted) => {
      const { level, count } = fieldsOf(counted);
      // Null for the materials without a level.
      return (level === null || typeof level === 'string') && typeof count === 'number';
    })
  );
}

const areNumbers = (...values: unknown[]) => values.every((value) => typeof value === 'number');

export function isAParsingReport(_status: number, body: unknown): boolean {
  const report = fieldsOf(body);
  const { total, recognized, flagged, notParsed } = fieldsOf(report.tasks);
  return (
    typeof report.name === 'string' &&
    areNumbers(
      report.exerciseCount,
      report.pendingFlagCount,
      report.readyExerciseCount,
      report.approvedExerciseCount,
      total,
      recognized,
      flagged,
      notParsed,
    ) &&
    Array.isArray(report.pagesWithoutText) &&
    Array.isArray(report.reasons) &&
    report.reasons.every((one) => {
      const { reason, pendingFlagCount } = fieldsOf(one);
      return typeof reason === 'string' && typeof pendingFlagCount === 'number';
    })
  );
}

export function areExercises(_status: number, body: unknown): boolean {
  return (
    Array.isArray(body) &&
    body.every((one) => {
      const { id, excluded } = fieldsOf(one);
      return typeof id === 'string' && typeof excluded === 'boolean';
    })
  );
}
