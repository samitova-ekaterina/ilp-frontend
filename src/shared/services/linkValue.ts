import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

// The value of a link from a letter stands after #: it is read once and taken out of the address at once.
export function useLinkValue(): string | null {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const [value] = useState(() => (hash.length > 1 ? hash.slice(1) : null));
  useEffect(() => {
    if (hash !== '') {
      void navigate({ pathname, search }, { replace: true });
    }
  }, [hash, pathname, search, navigate]);
  return value;
}
