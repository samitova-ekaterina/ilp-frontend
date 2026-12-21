import type { ReactNode } from 'react';
import styles from './ClosedFields.module.css';

// While a form is being sent its fields are closed: what is on the screen stays what has been sent.
export function ClosedFields({ closed, children }: { closed: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={closed} className={styles.fields}>
      {children}
    </fieldset>
  );
}
