import { ChevronDown } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import fieldStyles from './Field.module.css';
import { FieldFrame } from './FieldFrame';
import styles from './Select.module.css';

export type SelectOption = {
  value: string;
  label: string;
  // The language of the words of the option, when they are not in the language of the screen.
  lang?: string;
};

type SelectProps = Omit<
  ComponentPropsWithRef<'select'>,
  'id' | 'className' | 'children' | 'multiple' | 'size' | 'aria-invalid' | 'aria-describedby'
> & {
  label: string;
  options: SelectOption[];
  error?: string;
};

export function Select({ label, options, error, ...select }: SelectProps) {
  return (
    <FieldFrame label={label} note={error ? { kind: 'error', text: error } : undefined}>
      {(control) => (
        <>
          <select
            {...select}
            id={control.id}
            aria-invalid={control.invalid}
            aria-describedby={control.describedBy}
            className={`${fieldStyles.control} ${styles.select}`}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value} lang={option.lang}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className={styles.arrow} />
        </>
      )}
    </FieldFrame>
  );
}
