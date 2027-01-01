import type { ReactNode, Ref } from 'react';
import styles from './Button.module.css';

type ButtonProps = {
  variant: 'main' | 'secondary' | 'accent' | 'danger';
  disabled?: boolean;
  // The id of the words that add to the name, as the name of the chosen file or why it is refused.
  describedBy?: string;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
} & ({ type?: 'button'; onClick: () => void } | { type: 'submit'; onClick?: () => void });

// No larger size: in the place of the main button of a screen the place gives the button its height.
export function Button({
  variant,
  type = 'button',
  disabled = false,
  describedBy,
  ref,
  onClick,
  children,
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-describedby={describedBy}
      className={`${styles.button} ${styles[variant]}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
