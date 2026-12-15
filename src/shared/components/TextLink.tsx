import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import styles from './TextAction.module.css';

type TextLinkProps = {
  to: To;
  // A link the width of its row, as Terms in the window about the rights.
  wide?: boolean;
  children: ReactNode;
};

export function TextLink({ to, wide = false, children }: TextLinkProps) {
  return (
    <Link to={to} className={wide ? `${styles.action} ${styles.wide}` : styles.action}>
      {children}
    </Link>
  );
}
