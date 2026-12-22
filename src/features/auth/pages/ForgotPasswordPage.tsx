import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { ClosedFields } from '../../../shared/components/ClosedFields';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { TextField } from '../../../shared/components/TextField';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { emailRule } from '../../../shared/services/emailAddress';
import { applyRefusal, fieldErrorText } from '../../../shared/services/formRefusals';
import { refusalText } from '../../../shared/services/refusals';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useNotSentAfterLeaving } from '../../../shared/services/owner';
import { useShownRefusal } from '../../../shared/services/shownRefusal';
import { useSendPasswordResetLetter } from '../services/passwordReset';
import styles from './AuthForm.module.css';

const FIELDS = ['email'] as const;

const rules = z.object({ email: emailRule });

type Values = z.infer<typeof rules>;

export default function ForgotPasswordPage() {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  const sendLetter = useSendPasswordResetLetter();
  const onItsWay = useOnItsWay('password-reset-letter') || sendLetter.isPending;
  const shown = useShownRefusal('password-reset-letter');
  // The form stays after the answer: an address typed wrong can be corrected and sent again.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const fields = useClosedWhileSending();
  useNotSentAfterLeaving('password-reset-letter', () => {
    sendLetter.reset();
    fields.openWithoutAnAnswer();
  });
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(rules), defaultValues: { email: '' } });
  // The answer is about the address that was sent: once the field holds another one, it is not shown.
  const typed = useWatch({ control, name: 'email' });
  const sent = sentTo !== null && sentTo === typed;

  const send = handleSubmit((values) => {
    // A letter asked for on this page opened earlier is still on its way: one is asked for at a time.
    if (!askOnce('password-reset-letter')) {
      return;
    }
    fields.close();
    sendLetter.mutate(values, {
      onSuccess: () => {
        fields.open();
        setSentTo(values.email);
      },
      onError: (error) => {
        fields.open();
        const refusal = applyRefusal(error, setError, FIELDS);
        if (refusal !== null) {
          shown.show(refusal);
        }
      },
    });
  });

  const line = shown.refusal && refusalText(shown.refusal, common, i18n.language);
  const emailField = register('email');

  return (
    <>
      <PageHeading>{t('forgotPassword.title')}</PageHeading>
      <form
        noValidate
        className={styles.form}
        onSubmit={(event) => {
          shown.clear();
          setSentTo(null);
          void send(event);
        }}
      >
        <p className={styles.text}>{t('forgotPassword.text')}</p>
        <div className={styles.lines}>
          <ClosedFields closed={fields.closed}>
            <TextField
              label={t('forgotPassword.email')}
              type="email"
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
              error={errors.email && fieldErrorText(t, 'email', errors.email.message)}
              {...emailField}
            />
          </ClosedFields>
          {line ? <FormRefusal text={line} /> : null}
          {sent ? <FormRefusal text={t('forgotPassword.sent')} done /> : null}
        </div>
        <MainActions>
          <Button variant="main" type="submit" disabled={onItsWay || shown.waiting}>
            {onItsWay ? t('common:busy.send') : t('forgotPassword.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}
