import type { ReactNode } from 'react';
import styles from './Button.module.css';

type ButtonProps = {
  variant: 'main' | 'secondary' | 'accent' | 'danger';
  size?: 'regular' | 'compact';
  disabled?: boolean;
  children: ReactNode;
} & ({ type?: 'button'; onClick: () => void } | { type: 'submit'; onClick?: () => void });

// No larger size: in the place of the main button of a screen the place gives the button its height.
export function Button({
  variant,
  size = 'regular',
  type = 'button',
  disabled = false,
  onClick,
  children,
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`${styles.button} ${styles[variant]} ${styles[size]}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
