import { vi } from 'vitest';

// A test of a failure keeps the log of the test run clean and can look at what was written to the log.
export function silenceTheErrorLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {});
}
