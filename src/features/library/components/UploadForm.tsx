import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { ClosedFields } from '../../../shared/components/ClosedFields';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { MainActions } from '../../../shared/components/MainActions';
import { Select } from '../../../shared/components/Select';
import { languageOfTheTexts } from '../../../shared/i18n/i18n';
import type {
  CefrLevelResponse,
  LanguageResponse,
  UploadLimitsResponse,
} from '../../../shared/models/api';
import type { Role } from '../../../shared/models/role';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { applyRefusal, fieldErrorText } from '../../../shared/services/formRefusals';
import { languageName } from '../../../shared/services/languages';
import { takeTheLostFocus } from '../../../shared/services/lostFocus';
import { openAddress } from '../../../shared/services/openAddress';
import { hasLeft, useNotSentAfterLeaving } from '../../../shared/services/owner';
import { isApiError } from '../../../shared/services/request';
import { type Refusal, refusalOf, refusalText } from '../../../shared/services/refusals';
import { useShownRefusal } from '../../../shared/services/shownRefusal';
import { LIBRARY_PATH } from '../paths';
import { ACCEPTED_FILES, fileFault } from '../services/fileCheck';
import { useUploadMaterial } from '../services/materialUpload';
import { firstStudyLanguage } from '../services/studyLanguages';
import { valuesOfTheLimits } from '../services/uploadLimits';
import { FileField } from './FileField';
import { RightsQuestion } from './RightsQuestion';
import styles from './UploadForm.module.css';

// The fields are named as the fields of the request, so a refused field gets its error with no table between them.
const rules = z.object({
  file: z.custom<File | null>().refine((file) => file !== null, { error: 'missing' }),
  level: z.string().min(1, { error: 'not-blank' }),
  studyLanguage: z.string().min(1, { error: 'not-blank' }),
});

const FIELDS = ['file', 'level', 'studyLanguage'] as const;

// Until a file is chosen there is none; what is sent always has one.
type Values = z.input<typeof rules>;
type Sent = z.output<typeof rules>;
// The rules let no form without a file through.
type Chosen = Sent & { file: File };

// What the server has said of the file itself: under its name, as the refusals seen here at once.
function isOfTheFile(refusal: Refusal | null): boolean {
  return refusal?.code?.startsWith('material.') === true;
}

type UploadFormProps = {
  levels: CefrLevelResponse[];
  studyLanguages: LanguageResponse[];
  // None until they come, or when they have not come at all.
  limits: UploadLimitsResponse | undefined;
  // The current role says whom the material is for: there is no such choice on the screen.
  role: Role | null;
};

export function UploadForm({ levels, studyLanguages, limits, role }: UploadFormProps) {
  const { t, i18n } = useTranslation(['library', 'common']);
  const {
    register,
    control,
    handleSubmit,
    setError,
    clearErrors,
    reset,
    formState: { errors },
  } = useForm<Values, unknown, Sent>({
    resolver: zodResolver(rules),
    defaultValues: { file: null, level: '', studyLanguage: firstStudyLanguage(studyLanguages) },
  });
  const { field: chosen } = useController({ name: 'file', control });
  const file = chosen.value;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const upload = useUploadMaterial();
  const onItsWay = useOnItsWay('material-upload') || upload.isPending;
  const shown = useShownRefusal('material-upload');
  const fields = useClosedWhileSending();
  useNotSentAfterLeaving('material-upload', () => {
    upload.reset();
    fields.openWithoutAnAnswer();
  });
  // Looked at in each drawing: the limits may come after the file has been chosen. A file on its way is left to the server.
  const fault = file && !fields.closed ? fileFault(file, limits) : null;
  const ofTheFile = isOfTheFile(shown.refusal);
  const refused = fault !== null || (file !== null && (ofTheFile || errors.file !== undefined));
  // What the user is asked about the rights to, and what goes after "Yes, upload".
  const [asked, setAsked] = useState<Chosen | null>(null);

  // The focus goes on to the button of the file: after a choice, whose own button may go, and after a refusal of the
  // file, as a refused field takes it.
  const goesToTheFile = useRef(false);

  const send = () => {
    setAsked(null);
    // An upload from this form opened earlier is still on its way: one goes at a time.
    if (asked === null || !askOnce('material-upload')) {
      return;
    }
    shown.clear();
    fields.close();
    upload.mutate(
      { ...asked, role },
      {
        onSuccess: async () => {
          if (!hasLeft(pathname)) {
            await navigate(LIBRARY_PATH);
          }
          // Closed until the library is drawn. A user who stays after all finds the form without the uploaded file.
          if (openAddress() !== LIBRARY_PATH) {
            reset({ file: null, level: '', studyLanguage: asked.studyLanguage });
            fields.openWithoutAnAnswer();
          }
        },
        onError: (error) => {
          // Before the form opens: with limits that came meanwhile it opens with the file refused already.
          goesToTheFile.current = isApiError(error) && isOfTheFile(refusalOf(error));
          fields.open();
          const refusal = applyRefusal(error, setError, FIELDS);
          if (refusal !== null) {
            shown.show(refusal);
          }
        },
      },
    );
  };

  const nameId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const openTheWindowOfFiles = () => input.current?.click();

  // Counts the choices: the same refusal of the next file is said again.
  const [choices, setChoices] = useState(0);
  // Before the heading of the page, which takes a lost focus after the drawing.
  useLayoutEffect(() => {
    if (goesToTheFile.current) {
      goesToTheFile.current = false;
      (chooser.current ?? mainButton.current)?.focus();
    } else if (file !== null) {
      takeTheLostFocus(mainButton.current);
    }
  }, [file, refused]);

  const textOf = (name: keyof Values) =>
    errors[name] && fieldErrorText(t, name, errors[name].message);
  const values = valuesOfTheLimits(limits);
  const reason =
    shown.refusal && refusalText(shown.refusal, i18n.getFixedT(null, 'common'), values);
  const fileError = fault
    ? t(`common:refusals.${fault}`, values)
    : ofTheFile
      ? (reason ?? undefined)
      : textOf('file');
  const line = ofTheFile ? null : reason;
  const sending = onItsWay || fields.closed;
  const level = register('level');
  const studyLanguage = register('studyLanguage');

  return (
    <form
      noValidate
      className={styles.form}
      onSubmit={(event) => void handleSubmit((form) => setAsked(form as Chosen))(event)}
    >
      <div className={styles.fields}>
        <ClosedFields closed={fields.closed}>
          <input
            ref={input}
            type="file"
            accept={ACCEPTED_FILES}
            hidden
            onChange={({ target }) => {
              const next = target.files?.[0];
              if (next) {
                goesToTheFile.current = true;
                setChoices((count) => count + 1);
                // A file refused in the open window by late limits has closed it: the next one is asked about anew.
                setAsked(null);
                // What the server has said was about the file before; a pause goes on.
                shown.clear();
                // At once, and not after the next check of the form: the words would be said again beside the new file.
                clearErrors('file');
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
            refused={refused}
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
        </ClosedFields>
        {line ? <FormRefusal text={line} /> : null}
      </div>
      <MainActions>
        {refused ? (
          <Button
            ref={mainButton}
            variant="main"
            describedBy={`${nameId} ${errorId}`}
            onClick={openTheWindowOfFiles}
          >
            {t('upload.chooseAnother')}
          </Button>
        ) : (
          <Button ref={mainButton} variant="main" type="submit" disabled={sending || shown.waiting}>
            {sending ? t('common:busy.upload') : t('upload.submit')}
          </Button>
        )}
      </MainActions>
      <RightsQuestion
        file={asked !== null && !fault ? asked.file.name : null}
        onConfirm={send}
        onCancel={() => setAsked(null)}
      />
    </form>
  );
}
