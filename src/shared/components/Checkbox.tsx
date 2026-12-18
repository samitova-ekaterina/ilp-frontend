import { Check, X } from 'lucide-react';
import { type ChangeEvent, type Ref, useId } from 'react';
import fields from './Field.module.css';
import styles from './Checkbox.module.css';

type CheckboxProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
  name?: string;
  ref?: Ref<HTMLInputElement>;
};

// The whole line is pressed, the square with its text, as on the frames of the registration.
export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
  error,
  name,
  ref,
}: CheckboxProps) {
  const errorId = `${useId()}-error`;
  return (
    <div>
      <label className={styles.row}>
        <input
          ref={ref}
          type="checkbox"
          name={name}
          className={styles.input}
          checked={checked}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.checked)}
        />
        <span aria-hidden className={styles.box}>
          <Check className={styles.tick} />
        </span>
        <span className={styles.text}>{label}</span>
      </label>
      {error && (
        <p id={errorId} className={`${fields.note} ${fields.noteError}`}>
          <span className={fields.noteIcon}>
            <X aria-hidden />
          </span>
          {error}
        </p>
      )}
    </div>
  );
}
