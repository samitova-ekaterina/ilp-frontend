import satisfies from 'spdx-satisfies';

export const ALLOWED = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause'];
export const FONT_LICENCE = 'OFL-1.1';

// Fontsource publishes only fonts under these names, so the font licence is allowed to them alone.
const FONT_PACKAGE = /^@fontsource(-variable)?\//;

// With "AND" in a licence every part has to be allowed; an allowed name somewhere in the text is not enough.
export function isAllowed(licence, library) {
  const allowed = FONT_PACKAGE.test(library) ? [...ALLOWED, FONT_LICENCE] : ALLOWED;
  try {
    return satisfies(licence, allowed);
  } catch {
    // A text that is not a licence expression is refused, so a developer reads such a licence.
    return false;
  }
}
