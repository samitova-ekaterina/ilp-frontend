import { rolesOf } from '../../../shared/models/role';
import { currentRoleOf, useCurrentRole } from '../../../shared/services/currentRole';
import { useMe } from '../../../shared/services/me';

// Whom the materials on the page are for; null while it is not known who the user is.
export type Audience = 'students' | 'self' | 'all' | null;

// A user with both roles sees the materials of the role there is now; with one role all the own ones are of it.
export function useAudience(): Audience {
  const me = useMe();
  const remembered = useCurrentRole((state) => state.role);
  if (!me.data) {
    return null;
  }
  if (rolesOf(me.data).length < 2) {
    return 'all';
  }
  return currentRoleOf(me.data, remembered) === 'teacher' ? 'students' : 'self';
}

// The server gives the materials for everyone when it is not asked for one of the two.
export function valuesOf(audience: Audience): Record<string, string> {
  return audience === null || audience === 'all' ? {} : { audience };
}
