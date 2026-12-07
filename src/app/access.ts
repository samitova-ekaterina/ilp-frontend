import type { MeResponse } from '../shared/models/api';
import type { Role } from '../shared/models/role';
import { rolesOf } from '../shared/services/me';
import { roleOfPath } from './sections';

export const SIGN_IN_PATH = '/sign-in';
export const RETURN_PARAMETER = 'from';

const HOME: Record<Role, string> = { teacher: '/lessons', learner: '/today' };
const HOME_WITHOUT_A_ROLE = '/profile';

export type OpenedPage = {
  pathname: string;
  search: string;
  forGuest: boolean;
};

export function homeOf(person: MeResponse): string {
  const [role] = rolesOf(person);
  return role === undefined ? HOME_WITHOUT_A_ROLE : HOME[role];
}

// Only an address inside the application is taken: "//host" and "/\host" lead to another site.
function addressToReturnTo(search: string): string | null {
  const address = new URLSearchParams(search).get(RETURN_PARAMETER);
  return address?.match(/^\/(?![/\\])/) ? address : null;
}

function signInFrom(page: OpenedPage): string {
  const address = `${page.pathname}${page.search}`;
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
  const roleOfThePage = roleOfPath(page.pathname);
  return roleOfThePage !== null && !rolesOf(person).includes(roleOfThePage) ? homeOf(person) : null;
}
