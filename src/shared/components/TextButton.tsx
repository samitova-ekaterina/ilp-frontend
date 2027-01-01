import type { ReactNode } from 'react';
import styles from './TextAction.module.css';

type TextButtonProps = {
  onClick: () => void;
  // The language of the words on the button, when they are not in the language of the screen.
  lang?: string;
  // While its request is on its way the button is closed, so a second press sends nothing.
  disabled?: boolean;
  // A button the width of its row, as Terms in the window about the rights.
  wide?: boolean;
  // Whether what the button opens under itself is open now.
  expanded?: boolean;
  children: ReactNode;
};

export function TextButton({
  onClick,
  lang,
  disabled = false,
  wide = false,
  expanded,
  children,
}: TextButtonProps) {
  return (
    <button
      type="button"
      lang={lang}
      aria-expanded={expanded}
      className={wide ? `${styles.action} ${styles.wide}` : styles.action}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
