import type { ReactNode } from 'react';
import styles from './TextAction.module.css';

type TextButtonProps = {
  onClick: () => void;
  // The language of the words on the button, when they are not in the language of the screen.
  lang?: string;
  // While its request is on its way the button is closed, so a second press sends nothing.
  disabled?: boolean;
  children: ReactNode;
};

export function TextButton({ onClick, lang, disabled = false, children }: TextButtonProps) {
  return (
    <button
      type="button"
      lang={lang}
      className={styles.action}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
