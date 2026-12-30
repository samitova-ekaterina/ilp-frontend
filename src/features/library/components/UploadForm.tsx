import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { MainActions } from '../../../shared/components/MainActions';
import { Select } from '../../../shared/components/Select';
import { languageOfTheTexts } from '../../../shared/i18n/i18n';
import type {
  CefrLevelResponse,
  LanguageResponse,
  UploadLimitsResponse,
} from '../../../shared/models/api';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { languageName } from '../../../shared/services/languages';
import { takeTheLostFocus } from '../../../shared/services/lostFocus';
import { ACCEPTED_FILES, fileFault } from '../services/fileCheck';
import { firstStudyLanguage } from '../services/studyLanguages';
import { valuesOfTheLimits } from '../services/uploadLimits';
import { FileField } from './FileField';
import styles from './UploadForm.module.css';

// The fields are named as the fields of the request, so a refused field gets its error with no table between them.
const rules = z.object({
  file: z.custom<File | null>().refine((file) => file !== null, { error: 'missing' }),
  level: z.string().min(1, { error: 'not-blank' }),
  studyLanguage: z.string().min(1, { error: 'not-blank' }),
});

// Until a file is chosen there is none; what is sent always has one.
type Values = z.input<typeof rules>;
type Sent = z.output<typeof rules>;

type UploadFormProps = {
  levels: CefrLevelResponse[];
  studyLanguages: LanguageResponse[];
  // None until they come, or when they have not come at all.
  limits: UploadLimitsResponse | undefined;
};

export function UploadForm({ levels, studyLanguages, limits }: UploadFormProps) {
  const { t } = useTranslation(['library', 'common']);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Values, unknown, Sent>({
    resolver: zodResolver(rules),
    defaultValues: { file: null, level: '', studyLanguage: firstStudyLanguage(studyLanguages) },
  });
  const { field: chosen } = useController({ name: 'file', control });
  const file = chosen.value;
  // Looked at in each drawing: the limits may come after the file has been chosen.
  const fault = file && fileFault(file, limits);

  const nameId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const openTheWindowOfFiles = () => input.current?.click();

  // Counts the choices: the same refusal of the next file is said again.
  const [choices, setChoices] = useState(0);
  // The button pressed to choose a file, or taken away by limits that come later, passes the focus on to the next one.
  const justChosen = useRef(false);
  // Before the heading of the page, which takes a lost focus after the drawing.
  useLayoutEffect(() => {
    if (justChosen.current) {
      justChosen.current = false;
      (chooser.current ?? mainButton.current)?.focus();
    } else if (file !== null) {
      takeTheLostFocus(mainButton.current);
    }
  }, [file, fault]);

  const textOf = (name: keyof Values) =>
    errors[name] && fieldErrorText(t, name, errors[name].message);
  const values = valuesOfTheLimits(limits);
  // The words about a missing file go at once with the choice, before the form is checked again.
  const fileError = fault
    ? t(`common:refusals.${fault}`, values)
    : file === null
      ? textOf('file')
      : undefined;
  const level = register('level');
  const studyLanguage = register('studyLanguage');

  return (
    <form
      noValidate
      className={styles.form}
      onSubmit={(event) =>
        void handleSubmit(() => {
          // The question about the rights and the sending come with the next part.
        })(event)
      }
    >
      <div className={styles.fields}>
        <input
          ref={input}
          type="file"
          accept={ACCEPTED_FILES}
          hidden
          onChange={({ target }) => {
            const next = target.files?.[0];
            if (next) {
              justChosen.current = true;
              setChoices((count) => count + 1);
              chosen.onChange(next);
            }
            // Emptied, so that the same file can be chosen again, as after it was changed on the disk.
            target.value = '';
          }}
        />
        <FileField
          file={file}
          hint={t('upload.hint', values)}
          error={fileError}
          nameId={nameId}
          errorId={errorId}
          choice={choices}
          refused={fault !== null}
          chooser={(button) => {
            chooser.current = button;
            chosen.ref(button);
          }}
          onChoose={openTheWindowOfFiles}
        />
        <Select
          label={t('upload.level')}
          options={[
            { value: '', label: t('upload.notChosen') },
            ...levels.map(({ name }) => ({ value: name, label: name })),
          ]}
          error={textOf('level')}
          {...level}
        />
        <Select
          label={t('upload.studyLanguage')}
          options={studyLanguages.map((language) => ({
            value: language.code,
            label: languageName(language, languageOfTheTexts()),
          }))}
          error={textOf('studyLanguage')}
          {...studyLanguage}
        />
      </div>
      <MainActions>
        {fault ? (
          <Button
            ref={mainButton}
            variant="main"
            describedBy={`${nameId} ${errorId}`}
            onClick={openTheWindowOfFiles}
          >
            {t('upload.chooseAnother')}
          </Button>
        ) : (
          <Button ref={mainButton} variant="main" type="submit">
            {t('upload.submit')}
          </Button>
        )}
      </MainActions>
    </form>
  );
}
