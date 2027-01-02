import type { ParsingReportResponse } from '../../../shared/models/api';

export type ReportView = {
  // What is said in place of the numbers, when all of them would be zeros.
  instead: 'noExercises' | 'nothingLeft' | null;
  next: 'check' | 'continue' | 'upload' | null;
};

// An exercise may have no tasks, so the exercises are looked at before the numbers of the tasks.
export function viewOfTheReport({
  exerciseCount,
  pendingFlagCount,
  readyExerciseCount,
  approvedExerciseCount,
  tasks,
}: ParsingReportResponse): ReportView {
  if (exerciseCount === 0) {
    return { instead: 'noExercises', next: 'upload' };
  }
  if (pendingFlagCount > 0) {
    return { instead: null, next: 'check' };
  }
  if (approvedExerciseCount > 0) {
    return { instead: null, next: null };
  }
  if (readyExerciseCount > 0) {
    return { instead: null, next: 'continue' };
  }
  // What is left is excluded or has no type, and neither can be approved.
  return { instead: tasks.total === 0 ? 'nothingLeft' : null, next: 'upload' };
}
