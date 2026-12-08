import type { MeResponse } from '../shared/models/api';
import type { Role } from '../shared/models/role';
import { rolesOf } from '../shared/services/me';

export const SIGN_IN_PATH = '/sign-in';
export const RETURN_PARAMETER = 'from';

const HOME: Record<Role, string> = { teacher: '/lessons', learner: '/today' };
const HOME_WITHOUT_A_ROLE = '/profile';

export type OpenedPage = {
  pathname: string;
  search: string;
  hash: string;
  forGuest: boolean;
  role: Role | null;
};

export function homeOf(person: MeResponse): string {
  const [role] = rolesOf(person);
  return role === undefined ? HOME_WITHOUT_A_ROLE : HOME[role];
}

// The address is judged as the browser reads it: only an address inside the application is taken.
function addressToReturnTo(search: string): string | null {
  const address = new URLSearchParams(search).get(RETURN_PARAMETER);
  if (!address?.startsWith('/')) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(address, window.location.origin);
  } catch {
    return null;
  }
  const inside = `${url.pathname}${url.search}${url.hash}`;
  return url.origin === window.location.origin && !inside.startsWith('//') ? inside : null;
}

function signInFrom(page: OpenedPage): string {
  const address = `${page.pathname}${page.search}${page.hash}`;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ [RETURN_PARAMETER]: address })}`;
}

// The one place that decides who may see a page. Null: the page is shown; an address: the person is sent there.
export function redirectFor(person: MeResponse | null, page: OpenedPage): string | null {
  if (person === null) {
    return page.forGuest ? null : signInFrom(page);
  }
  if (page.forGuest) {
    return addressToReturnTo(page.search) ?? homeOf(person);
  }
  return page.role !== null && !rolesOf(person).includes(page.role) ? homeOf(person) : null;
}
