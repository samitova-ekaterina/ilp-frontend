import { useMatches } from 'react-router';
import type { Role } from '../shared/models/role';

export type RouteHandle = { guest?: boolean; role?: Role };

// A page is judged by the route the router has chosen for it, not by the spelling of its address.
export function useOpenedRoute(): { forGuest: boolean; role: Role | null } {
  const handles = useMatches().map((match) => match.handle as RouteHandle | undefined);
  return {
    forGuest: handles.some((handle) => handle?.guest === true),
    role: handles.find((handle) => handle?.role !== undefined)?.role ?? null,
  };
}
