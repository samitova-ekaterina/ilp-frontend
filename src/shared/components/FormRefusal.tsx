import { X } from 'lucide-react';
import styles from './Field.module.css';

type FormRefusalProps = {
  id: string;
  text: string;
};

// A refusal of the whole form, not of one field, stands under the last field in the look of a field error.
export function FormRefusal({ id, text }: FormRefusalProps) {
  return (
    <p id={id} role="alert" className={`${styles.note} ${styles.noteError}`}>
      <span className={styles.noteIcon}>
        <X aria-hidden />
      </span>
      {text}
    </p>
  );
}
