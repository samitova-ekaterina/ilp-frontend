import { matchPath } from 'react-router';

// The place "Skip to content" leads to.
export const CONTENT_ID = 'content';

// The router reads each part of the address decoded, so /%70assword opens /password: the same reading here.
// A slash written as %2F stays inside its part, and a part that is not a valid code is read as it stands.
function asTheRouterReads(pathname: string): string {
  return pathname
    .split('/')
    .map((part) => {
      try {
        return decodeURIComponent(part).replaceAll('/', '%2F');
      } catch {
        return part;
      }
    })
    .join('/');
}

// The router opens a page also when the letters of the address differ in case or a slash ends it: the same rule here.
export function isThePage(pathname: string, path: string): boolean {
  return matchPath(path, asTheRouterReads(pathname)) !== null;
}

// Two addresses of one page: its form stays open when the one takes the place of the other.
export function isTheSameAddress(one: string, other: string): boolean {
  const [first, second] = [one, other].map((pathname) =>
    asTheRouterReads(pathname)
      .toLowerCase()
      .replace(/(?<=.)\/+$/, ''),
  );
  return first === second;
}

// The address of the page itself or of a page under it.
export function isUnder(pathname: string, path: string): boolean {
  return matchPath({ path, end: false }, asTheRouterReads(pathname)) !== null;
}
