import { Check, X } from 'lucide-react';
import styles from './Field.module.css';

type FormRefusalProps = {
  id?: string;
  text: string;
  // A line that tells the form was sent, in the look of a correct field.
  done?: boolean;
};

// A refusal of the whole form, not of one field, stands under the last field in the look of a field error.
export function FormRefusal({ id, text, done = false }: FormRefusalProps) {
  return (
    <p
      id={id}
      role={done ? 'status' : 'alert'}
      className={`${styles.note} ${done ? styles.noteCorrect : styles.noteError}`}
    >
      <span className={styles.noteIcon}>{done ? <Check aria-hidden /> : <X aria-hidden />}</span>
      {text}
    </p>
  );
}
