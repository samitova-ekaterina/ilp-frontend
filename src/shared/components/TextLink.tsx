import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import styles from './TextAction.module.css';

type TextLinkProps = {
  to: To;
  children: ReactNode;
};

export function TextLink({ to, children }: TextLinkProps) {
  return (
    <Link to={to} className={styles.action}>
      {children}
    </Link>
  );
}
