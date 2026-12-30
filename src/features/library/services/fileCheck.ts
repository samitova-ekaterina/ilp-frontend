import type { UploadLimitsResponse } from '../../../shared/models/api';

const PDF = 'application/pdf';

// What the window of the system offers to choose; the user can still choose any other file there.
export const ACCEPTED_FILES = `${PDF},.pdf`;

// The names of the refusals of the server, so a file refused here and there is told in the same words.
export type FileFault = 'material.unreadable-file' | 'material.file-too-large';

// Some systems give a file no type, so the ending of its name counts as well.
function isAPdf({ name, type }: File): boolean {
  return type === PDF || name.toLowerCase().endsWith('.pdf');
}

// What is wrong with the file before it is sent. The pages are counted by the server only.
export function fileFault(file: File, limits: UploadLimitsResponse | undefined): FileFault | null {
  if (!isAPdf(file) || file.size === 0) {
    return 'material.unreadable-file';
  }
  return limits !== undefined && file.size > limits.maxFileSizeBytes
    ? 'material.file-too-large'
    : null;
}
