import type { MouseEvent, ReactNode, Ref } from 'react';
import styles from './Button.module.css';

type ButtonProps = {
  // notYet: something else is to be done first, and a press says what.
  variant: 'main' | 'secondary' | 'accent' | 'danger' | 'notYet';
  disabled?: boolean;
  // The id of the words that add to the name, as the name of the chosen file or why it is refused.
  describedBy?: string;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
} & (
  | {
      type?: 'button';
      onClick: (press: MouseEvent<HTMLButtonElement>) => void;
      // Cannot be pressed for a while and stays where it is, as Show more: unlike a disabled one it keeps the focus.
      busy?: boolean;
    }
  // The form would still be sent by a busy button and by Enter in a field: a form on its way disables its button.
  | { type: 'submit'; onClick?: () => void; busy?: never }
);

// No larger size: in the place of the main button of a screen the place gives the button its height.
export function Button({
  variant,
  type = 'button',
  disabled = false,
  busy = false,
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
      aria-disabled={busy || undefined}
      aria-describedby={describedBy}
      className={`${styles.button} ${styles[variant]}`}
      onClick={busy ? undefined : onClick}
    >
      {children}
    </button>
  );
}
