import type { MeResponse } from '../shared/models/api';
import type { Role } from '../shared/models/role';
import { currentRoleOf, HOME_OF_ROLE, type RoleMemory } from '../shared/services/currentRole';
import { rolesOf } from '../shared/services/me';
import { RETURN_PARAMETER } from '../shared/services/returnAddress';
import { SIGN_IN_PATH } from '../shared/services/session';
import { MENU } from './sections';

export { SIGN_IN_PATH };
export {
  EMAIL_CONFIRMATION_PATH,
  FORGOT_PASSWORD_PATH,
  PASSWORD_RESET_PATH,
} from '../features/auth/paths';
export const CREATE_ACCOUNT_PATH = '/create-account';

const HOME_WITHOUT_A_ROLE = '/profile';

export type OpenedPage = {
  pathname: string;
  search: string;
  hash: string;
  forGuest: boolean;
  forEveryone: boolean;
  role: Role | null;
};

// A user with both roles comes back to the section of the last time, if the menu of the current role has it.
export function homeOf(user: MeResponse, memory: RoleMemory): string {
  const role = currentRoleOf(user, memory.role);
  if (role === null) {
    return HOME_WITHOUT_A_ROLE;
  }
  const remembered = MENU[role].find((section) => section.path === memory.section);
  return remembered !== undefined && rolesOf(user).length > 1
    ? remembered.path
    : HOME_OF_ROLE[role];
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

// The one place that decides who may see a page. Null: the page is shown; an address: the user is sent there.
export function redirectFor(
  user: MeResponse | null,
  page: OpenedPage,
  memory: RoleMemory,
): string | null {
  if (page.forEveryone) {
    return null;
  }
  if (user === null) {
    return page.forGuest ? null : signInFrom(page);
  }
  if (page.forGuest) {
    return addressToReturnTo(page.search) ?? homeOf(user, memory);
  }
  return page.role !== null && !rolesOf(user).includes(page.role) ? homeOf(user, memory) : null;
}
