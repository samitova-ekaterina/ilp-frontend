import { type RefObject, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useToasts } from '../../../shared/services/toasts';
import { PROFILE_PATH } from '../paths';

// After a saved change the user is back in the profile, where the row shows the new value, and reads what happened.
export function useBackToTheProfile() {
  const navigate = useNavigate();
  return (said: string) => {
    useToasts.getState().showDone(said);
    void navigate(PROFILE_PATH);
  };
}

// Whether the form is still open: a result that comes after it was left, or after the user changed, does not move the page.
export function useStillOpen(): RefObject<boolean> {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return open;
}
