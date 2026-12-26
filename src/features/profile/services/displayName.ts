// As the server rule of a name: spaces of any kind at the edges do not count, invisible signs alone are no name.
const EDGES = /^\p{White_Space}+|\p{White_Space}+$/gu;
const NOTHING_SEEN = /^[\p{White_Space}\p{Cf}\p{Cc}]*$/u;
export const DISPLAY_NAME_MAX = 100;

export function displayNameAsKept(name: string): string {
  return name.replace(EDGES, '');
}

export function displayNameFault(name: string): 'not-blank' | 'size' | null {
  if (NOTHING_SEEN.test(name)) {
    return 'not-blank';
  }
  // Counted in signs as the server counts them, so a letter outside the basic plane is one sign.
  return [...displayNameAsKept(name)].length > DISPLAY_NAME_MAX ? 'size' : null;
}
