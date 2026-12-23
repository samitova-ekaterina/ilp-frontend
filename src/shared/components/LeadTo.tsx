import { useEffect, useEffectEvent, useRef } from 'react';
import { type To, useLocation, useNavigate, useNavigation } from 'react-router';

// Leads to a page in place of the one open and does not give up: Back and Forward pressed on the way stop it,
// and may bring the very entry of the history the way started from. While this stands on the screen, the user has
// not arrived, so each way that ends here starts the next one.
export function LeadTo({ to }: { to: To }) {
  const navigate = useNavigate();
  const idle = useNavigation().state === 'idle';
  // A page downloaded before opens with no waiting: that the user has got there shows only in the entry.
  const { key } = useLocation();
  const go = useEffectEvent(() => void navigate(to, { replace: true }));
  const started = useRef(false);
  useEffect(() => {
    if (idle || !started.current) {
      started.current = true;
      go();
    }
  }, [idle, key]);
  return null;
}
