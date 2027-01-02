import { X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { leadToTheContent } from '../services/lostFocus';
import styles from './ToastList.module.css';

// A message may go while its button has the focus, pressed or with the end of a pause: a user of the keyboard goes on
// from the window or from the content of the page, not from the beginning.
export function CloseMessage({ label, onClose }: { label: string; onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const own = button.current;
    return () => {
      const content = document.querySelector('main');
      const { activeElement: now } = document;
      const window = own?.closest('dialog');
      // Pressed with the mouse in Safari, the button has no focus, and the content has it already.
      if (!window && (now === own || now === content)) {
        leadToTheContent(content);
      } else if (window && now === own) {
        window.querySelector('button')?.focus();
      }
    };
  }, []);
  return (
    <button
      ref={button}
      type="button"
      aria-label={label}
      className={styles.close}
      onClick={onClose}
    >
      <X aria-hidden className={styles.closeIcon} />
    </button>
  );
}
