import { Check, X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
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
  // The id of an error line under another field that is about this field too, as the refusal of a sign-in.
  markedBy?: string;
  children: (control: FieldControl) => ReactNode;
};

// Every kind of field takes its name, frame and line under it from here, so they cannot drift apart.
export function FieldFrame({ label, note, markedBy, children }: FieldFrameProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const error = note?.kind === 'error' || markedBy !== undefined;
  // Of several refused fields the page moves to the one that has taken the focus.
  const frame = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const refused = note?.kind === 'error';
  useEffect(() => {
    if (refused && frame.current?.contains(document.activeElement)) {
      line.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [refused]);
  const describedBy = [note ? noteId : undefined, markedBy].filter(Boolean).join(' ') || undefined;
  return (
    <div ref={frame} className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={error ? `${styles.box} ${styles.boxError}` : styles.box}>
        {children({ id, describedBy, invalid: error || undefined })}
      </div>
      {note && (
        <p
          ref={line}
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
