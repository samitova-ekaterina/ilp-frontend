import type { ReactNode } from 'react';
import styles from './MainActions.module.css';

type MainActionsProps = {
  children: ReactNode;
};

// The last thing on a page: on a phone the buttons stand at the bottom of the screen, above the menu.
export function MainActions({ children }: MainActionsProps) {
  return <div className={styles.actions}>{children}</div>;
}
