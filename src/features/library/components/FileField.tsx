import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { HintButton } from '../../../shared/components/HintButton';
import styles from './FileField.module.css';

type FileFieldProps = {
  file: File | null;
  hint: string;
  // Why the form is not sent: no file is chosen, or the chosen one is refused.
  error?: string;
  nameId: string;
  errorId: string;
  // The number of the choice the error is about.
  choice: number;
  // Of a refused file another one is chosen with the main button of the screen, so there is none here.
  refused: boolean;
  chooser: Ref<HTMLButtonElement>;
  onChoose: () => void;
};

// The first row of the upload: the name of the file or the button to choose it, with the ? about the limits.
export function FileField({
  file,
  hint,
  error,
  nameId,
  errorId,
  choice,
  refused,
  chooser,
  onChoose,
}: FileFieldProps) {
  const { t } = useTranslation('library');
  return (
    <div className={styles.field}>
      <div className={styles.row}>
        {file ? (
          <p id={nameId} className={styles.name}>
            {file.name}
          </p>
        ) : (
          <Button
            ref={chooser}
            variant="accent"
            describedBy={error ? errorId : undefined}
            onClick={onChoose}
          >
            {t('upload.choose')}
          </Button>
        )}
        <HintButton label={t('upload.about')} text={hint} />
      </div>
      {error ? <FormRefusal key={`${choice} ${error}`} id={errorId} text={error} /> : null}
      {file && !refused ? (
        <div className={styles.another}>
          <Button ref={chooser} variant="secondary" describedBy={nameId} onClick={onChoose}>
            {t('upload.chooseAnother')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
