import { useMatches } from 'react-router';
import type { Role } from '../shared/models/role';

// A page for everyone opens for a guest and for a signed-in user alike, as a page of a link from a letter.
// noMenuOnPhone: the page works on one thing at a time, so on a phone it has the whole screen and Back leads from it.
// ownSignIn: the page offers the sign-in itself where it is needed, so the menu of a guest offers no second one.
export type RouteHandle = {
  guest?: boolean;
  forEveryone?: boolean;
  ownSignIn?: boolean;
  noMenuOnPhone?: boolean;
  role?: Role;
};

export type OpenedRoute = {
  forGuest: boolean;
  forEveryone: boolean;
  ownSignIn: boolean;
  noMenuOnPhone: boolean;
  role: Role | null;
};

// A page is judged by the route the router has chosen for it, not by the spelling of its address.
export function useOpenedRoute(): OpenedRoute {
  const handles = useMatches().map((match) => match.handle as RouteHandle | undefined);
  return {
    forGuest: handles.some((handle) => handle?.guest === true),
    forEveryone: handles.some((handle) => handle?.forEveryone === true),
    ownSignIn: handles.some((handle) => handle?.ownSignIn === true),
    noMenuOnPhone: handles.some((handle) => handle?.noMenuOnPhone === true),
    role: handles.find((handle) => handle?.role !== undefined)?.role ?? null,
  };
}
