import { matchPath } from 'react-router';

// The router opens a page also when the letters of the address differ in case or a slash ends it: the same rule here.
export function isThePage(pathname: string, path: string): boolean {
  return matchPath(path, pathname) !== null;
}

// The address of the page itself or of a page under it.
export function isUnder(pathname: string, path: string): boolean {
  return matchPath({ path, end: false }, pathname) !== null;
}
