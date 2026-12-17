import { useMatches } from 'react-router';
import type { Role } from '../shared/models/role';

// A page for everyone opens for a guest and for a signed-in user alike, as a page of a link from a letter.
export type RouteHandle = { guest?: boolean; forEveryone?: boolean; role?: Role };

export type OpenedRoute = { forGuest: boolean; forEveryone: boolean; role: Role | null };

// A page is judged by the route the router has chosen for it, not by the spelling of its address.
export function useOpenedRoute(): OpenedRoute {
  const handles = useMatches().map((match) => match.handle as RouteHandle | undefined);
  return {
    forGuest: handles.some((handle) => handle?.guest === true),
    forEveryone: handles.some((handle) => handle?.forEveryone === true),
    role: handles.find((handle) => handle?.role !== undefined)?.role ?? null,
  };
}
