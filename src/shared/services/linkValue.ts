import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

// What stands after # is the value of a link from a letter, unless it names a place on the page, as "Skip to content".
function valueIn(hash: string): string | null {
  const after = hash.slice(1);
  return after === '' || document.getElementById(after) !== null ? null : after;
}

// The value is taken out of the address at once and kept; a link with another value, opened in this tab, replaces it.
export function useLinkValue(): string | null {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const arrived = valueIn(hash);
  const [value, setValue] = useState(arrived);
  if (arrived !== null && arrived !== value) {
    setValue(arrived);
  }
  useEffect(() => {
    if (arrived !== null) {
      void navigate({ pathname, search }, { replace: true });
    }
  }, [arrived, pathname, search, navigate]);
  return value;
}
