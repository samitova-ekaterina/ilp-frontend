import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import styles from './Button.module.css';

type ButtonLinkProps = {
  to: To;
  children: ReactNode;
};

// A move to another page in the look of a button with the frame of the accent, as Create account on a computer.
export function ButtonLink({ to, children }: ButtonLinkProps) {
  return (
    <Link to={to} className={`${styles.button} ${styles.accent} ${styles.link}`}>
      {children}
    </Link>
  );
}
