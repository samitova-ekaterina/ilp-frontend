import type { ComponentPropsWithRef, ReactNode } from 'react';
import styles from './Field.module.css';
import { type FieldNote, FieldFrame } from './FieldFrame';

export type TextFieldProps = Omit<
  ComponentPropsWithRef<'input'>,
  'id' | 'className' | 'children' | 'aria-invalid' | 'aria-describedby'
> & {
  label: string;
  error?: string;
  // For a line under the field that is not an error, such as the rule of a new password.
  note?: FieldNote;
  // For a button inside the field, such as the eye of a password.
  end?: ReactNode;
  markedBy?: string;
};

export function TextField({ label, error, note, end, markedBy, ...input }: TextFieldProps) {
  return (
    <FieldFrame
      label={label}
      note={error ? { kind: 'error', text: error } : note}
      markedBy={markedBy}
    >
      {(control) => (
        <>
          <input
            {...input}
            id={control.id}
            aria-invalid={control.invalid}
            aria-describedby={control.describedBy}
            className={`${styles.control} ${styles.input}`}
          />
          {end && <span className={styles.end}>{end}</span>}
        </>
      )}
    </FieldFrame>
  );
}
