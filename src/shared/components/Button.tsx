import type { ReactNode } from 'react';
import styles from './Button.module.css';

type ButtonProps = {
  variant: 'main' | 'second';
  onClick: () => void;
  children: ReactNode;
};

export function Button({ variant, onClick, children }: ButtonProps) {
  return (
    <button type="button" className={`${styles.button} ${styles[variant]}`} onClick={onClick}>
      {children}
    </button>
  );
}
