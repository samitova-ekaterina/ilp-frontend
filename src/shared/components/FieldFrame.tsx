import { Check, X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import styles from './Field.module.css';

export type FieldNote = { kind: 'error' | 'correct'; text: string };

export type FieldControl = {
  id: string;
  describedBy: string | undefined;
  invalid: true | undefined;
};

type FieldFrameProps = {
  label: string;
  note?: FieldNote;
  children: (control: FieldControl) => ReactNode;
};

// Every kind of field takes its name, frame and line under it from here, so they cannot drift apart.
export function FieldFrame({ label, note, children }: FieldFrameProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const error = note?.kind === 'error';
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={error ? `${styles.box} ${styles.boxError}` : styles.box}>
        {children({ id, describedBy: note ? noteId : undefined, invalid: error || undefined })}
      </div>
      {note && (
        <p
          id={noteId}
          className={`${styles.note} ${error ? styles.noteError : styles.noteCorrect}`}
        >
          <span className={styles.noteIcon}>
            {error ? <X aria-hidden /> : <Check aria-hidden />}
          </span>
          {note.text}
        </p>
      )}
    </div>
  );
}
