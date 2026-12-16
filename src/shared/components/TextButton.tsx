import type { ReactNode } from 'react';
import styles from './TextAction.module.css';

type TextButtonProps = {
  onClick: () => void;
  // The language of the words on the button, when they are not in the language of the screen.
  lang?: string;
  children: ReactNode;
};

export function TextButton({ onClick, lang, children }: TextButtonProps) {
  return (
    <button type="button" lang={lang} className={styles.action} onClick={onClick}>
      {children}
    </button>
  );
}
