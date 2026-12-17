import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import styles from './Button.module.css';

type ButtonLinkProps = {
  to: To;
  // The main look, when the move is the main action of the page, as Sign in after a new password.
  main?: boolean;
  children: ReactNode;
};

// A move to another page in the look of a button with the frame of the accent, as Create account on a computer.
export function ButtonLink({ to, main = false, children }: ButtonLinkProps) {
  return (
    <Link
      to={to}
      className={`${styles.button} ${main ? styles.main : styles.accent} ${styles.link}`}
    >
      {children}
    </Link>
  );
}
