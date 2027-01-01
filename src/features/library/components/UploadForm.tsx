import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useController, useForm, type UseFormSetError } from 'react-hook-form';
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
import { LIBRARY_PATH } from '../../../shared/services/libraryPaths';
import { takeTheLostFocus } from '../../../shared/services/lostFocus';
import { openAddress } from '../../../shared/services/openAddress';
import { hasLeft, useNotSentAfterLeaving } from '../../../shared/services/owner';
import { refusalText } from '../../../shared/services/refusals';
import { useShownRefusal } from '../../../shared/services/shownRefusal';
import {
  anotherFile,
  type ChosenFile,
  reasonAboutTheFile,
  refusalOfTheFile,
  refusedFile,
  textOfTheRefusal,
} from '../services/chosenFile';
import { ACCEPTED_FILES } from '../services/fileCheck';
import { useUploadMaterial } from '../services/materialUpload';
import { firstStudyLanguage } from '../services/studyLanguages';
import { valuesOfTheLimits } from '../services/uploadLimits';
import { FileField } from './FileField';
import { RightsQuestion } from './RightsQuestion';
import styles from './UploadForm.module.css';

// The fields are named as the fields of the request, so a refused field gets its error with no table between them.
const rules = z.object({
  file: z.custom<ChosenFile | null>().refine((chosen) => chosen !== null, { error: 'missing' }),
  level: z.string().min(1, { error: 'not-blank' }),
  studyLanguage: z.string().min(1, { error: 'not-blank' }),
});

const FIELDS = ['file', 'level', 'studyLanguage'] as const;

// Until a file is chosen there is none; what is sent always has one.
type Values = z.input<typeof rules>;
type Sent = z.output<typeof rules>;
// The rules let no form without a file through.
type Filled = Sent & { file: ChosenFile };

type UploadFormProps = {
  levels: CefrLevelResponse[];
  studyLanguages: LanguageResponse[];
  // None until they come, or when they have not come at all.
  limits: UploadLimitsResponse | undefined;
  // The current role says whom the material is for: there is no such choice on the screen.
  role: Role | null;
};

// Of its own the form keeps the file with what is said of it and the question; the sending, a pause and the rest are of the common services.
export function UploadForm({ levels, studyLanguages, limits, role }: UploadFormProps) {
  const { t, i18n } = useTranslation(['library', 'common']);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<Values, unknown, Sent>({
    resolver: zodResolver(rules),
    defaultValues: { file: null, level: '', studyLanguage: firstStudyLanguage(studyLanguages) },
  });
  const { field } = useController({ name: 'file', control });
  const chosen = field.value;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const upload = useUploadMaterial();
  const shown = useShownRefusal('material-upload');
  const fields = useClosedWhileSending();
  // Closed also for an upload from this form opened earlier: what comes back belongs to the file before.
  const closed = useOnItsWay('material-upload') || fields.closed;
  useNotSentAfterLeaving('material-upload', () => {
    upload.reset();
    fields.openWithoutAnAnswer();
  });
  const refused = refusalOfTheFile(chosen, limits, closed);
  // What the user is asked about the rights to, and what goes after "Yes, upload": the question is of its own file only.
  const [asked, setAsked] = useState<Filled | null>(null);
  const question = asked?.file.number === chosen?.number && refused === null ? asked : null;

  const refuse = ({ file }: Filled, error: unknown) => {
    // A refused field takes the focus, and a closed one cannot.
    fields.open();
    // An error of the field of the file is kept with the file; the other fields keep their own.
    const refuseTheField: UseFormSetError<Values> = (name, given, options) =>
      name === 'file'
        ? field.onChange(refusedFile(file, { field: String(given.message) }))
        : setError(name, given, options);
    const refusal = applyRefusal(error, refuseTheField, FIELDS);
    const ofTheFile = reasonAboutTheFile(refusal);
    if (ofTheFile !== null) {
      field.onChange(refusedFile(file, ofTheFile));
    } else if (refusal !== null) {
      shown.show(refusal);
    }
  };

  const send = (sent: Filled) => {
    setAsked(null);
    // An upload from this form opened earlier is still on its way: one goes at a time.
    if (!askOnce('material-upload')) {
      return;
    }
    shown.clear();
    fields.close();
    upload.mutate(
      { ...sent, file: sent.file.file, role },
      {
        onSuccess: async () => {
          if (!hasLeft(pathname)) {
            await navigate(LIBRARY_PATH);
          }
          // Closed until the library is drawn. A user who stays after all finds the form without the uploaded file.
          if (openAddress() !== LIBRARY_PATH) {
            reset({ file: null, level: '', studyLanguage: sent.studyLanguage });
            fields.openWithoutAnAnswer();
          }
        },
        onError: (error) => refuse(sent, error),
      },
    );
  };

  const nameId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const openTheWindowOfFiles = () => input.current?.click();

  // The record is new after a choice and after a refusal: both lead to the button of the file, before the heading takes a lost focus.
  useLayoutEffect(() => {
    if (chosen !== null) {
      (chooser.current ?? mainButton.current)?.focus();
    }
  }, [chosen]);
  // Limits that come later may take a button away; the focus is not moved from where the user is.
  const isRefused = refused !== null;
  useLayoutEffect(() => {
    if (isRefused) {
      takeTheLostFocus(mainButton.current);
    }
  }, [isRefused]);

  const tOfAll = i18n.getFixedT(null, 'common');
  const textOf = (name: keyof Values) =>
    errors[name] && fieldErrorText(t, name, errors[name].message);
  const values = valuesOfTheLimits(limits);
  const fileError =
    refused !== null
      ? textOfTheRefusal(refused, t, tOfAll, limits)
      : chosen === null
        ? textOf('file')
        : undefined;
  const sending = closed || upload.isPending;
  const level = register('level');
  const studyLanguage = register('studyLanguage');

  return (
    <form
      noValidate
      className={styles.form}
      onSubmit={(event) => void handleSubmit((form) => setAsked(form as Filled))(event)}
    >
      <div className={styles.fields}>
        <ClosedFields closed={closed}>
          <input
            ref={input}
            type="file"
            accept={ACCEPTED_FILES}
            hidden
            onChange={({ target }) => {
              const next = target.files?.[0];
              if (next) {
                // What the server has said was about the form with the file before; a pause goes on.
                shown.clear();
                field.onChange(anotherFile(chosen, next));
              }
              // Emptied, so that the same file can be chosen again, as after it was changed on the disk.
              target.value = '';
            }}
          />
          <FileField
            file={chosen?.file ?? null}
            hint={`${t('upload.hint', values)}. ${t('upload.bestWith')}`}
            error={fileError}
            nameId={nameId}
            errorId={errorId}
            choice={chosen?.number ?? 0}
            refused={isRefused}
            chooser={(button) => {
              chooser.current = button;
              field.ref(button);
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
        {shown.refusal ? <FormRefusal text={refusalText(shown.refusal, tOfAll, values)} /> : null}
      </div>
      <MainActions>
        {isRefused ? (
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
        file={question?.file.file.name ?? null}
        onConfirm={() => question && send(question)}
        onCancel={() => setAsked(null)}
      />
    </form>
  );
}
