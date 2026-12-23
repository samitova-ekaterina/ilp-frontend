import { useLocation, useNavigate } from 'react-router';
import { hasLeft } from '../../../shared/services/owner';
import { PROFILE_PATH } from '../paths';

// After a saved change the user is back in the profile, where the row shows the new value.
// A user already on the way to another page goes on there; what was saved is told in either case.
export function useBackToTheProfile() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return () => {
    if (!hasLeft(pathname)) {
      void navigate(PROFILE_PATH);
    }
  };
}
