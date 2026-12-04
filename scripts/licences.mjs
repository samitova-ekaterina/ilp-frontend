import satisfies from 'spdx-satisfies';

export const ALLOWED = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'OFL-1.1'];

// With "AND" in a licence every part has to be allowed; an allowed name somewhere in the text is not enough.
export function isAllowed(licence) {
  try {
    return satisfies(licence, ALLOWED);
  } catch {
    // A text that is not a licence expression is refused, so a person reads such a licence.
    return false;
  }
}
