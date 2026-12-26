import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { TextField } from '../../../shared/components/TextField';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { useMe } from '../../../shared/services/me';
import { ChangeScreen } from '../components/ChangeScreen';
import styles from '../components/ChangeScreen.module.css';
import { displayNameFault } from '../services/displayName';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { useChangeProfile } from '../services/profile';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile } from '../services/saved';
import { useSavedUntilThePress } from '../services/savedAtThePress';

const FIELDS = ['displayName'] as const;

const rules = z.object({
  displayName: z.string().superRefine((name, context) => {
    const fault = displayNameFault(name);
    if (fault !== null) {
      context.addIssue({ code: 'custom', message: fault });
    }
  }),
});

type Values = z.infer<typeof rules>;

export default function NamePage() {
  const { t } = useTranslation('profile');
  const me = useMe();
  const change = useChangeProfile('name');
  const onItsWay = useOnItsWay('name');
  const back = useBackToTheProfile();
  const refusalId = useId();
  const shown = useSavedUntilThePress<Values>({ displayName: me.data?.displayName ?? '' });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    values: shown.values,
    resetOptions: { keepDirtyValues: true },
  });
  const refusal = useRefusalLine(setError, FIELDS, 'name');
  const fields = useClosedWhileSending();

  const send = handleSubmit((values) => {
    // The name saved from this form opened earlier is still on its way: one is sent at a time.
    if (!askOnce('name')) {
      return;
    }
    refusal.clear();
    fields.close();
    shown.keep();
    change.mutate(values, {
      onSuccess: () => {
        fields.open();
        back();
      },
      onError: (error) => {
        fields.open();
        refusal.take(error);
      },
    });
  });
  const line = refusal.line;

  const field = register('displayName');
  return (
    <ChangeScreen
      title={t('rows.name')}
      busy={change.isPending || onItsWay}
      closed={fields.closed}
      waiting={refusal.waiting}
      onSubmit={(event) => void send(event)}
    >
      <div className={styles.lines}>
        <TextField
          label={t('rows.name')}
          autoComplete="name"
          error={errors.displayName && fieldErrorText(t, 'displayName', errors.displayName.message)}
          markedBy={line ? refusalId : undefined}
          {...field}
        />
        {line ? <FormRefusal id={refusalId} text={line} /> : null}
      </div>
    </ChangeScreen>
  );
}
