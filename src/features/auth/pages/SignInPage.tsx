import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { ClosedFields } from '../../../shared/components/ClosedFields';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { PasswordField } from '../../../shared/components/PasswordField';
import { TextField } from '../../../shared/components/TextField';
import { TextLink } from '../../../shared/components/TextLink';
import {
  rememberTheAcceptedAction,
  useAcceptedAction,
} from '../../../shared/services/acceptedAction';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { applyRefusal, fieldErrorText } from '../../../shared/services/formRefusals';
import { nobodyIsKnown } from '../../../shared/services/me';
import { useNotSentAfterLeaving } from '../../../shared/services/owner';
import { refusalText } from '../../../shared/services/refusals';
import { keptReturn } from '../../../shared/services/returnAddress';
import { useSignIn } from '../../../shared/services/session';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useShownRefusal } from '../../../shared/services/shownRefusal';
import { FORGOT_PASSWORD_PATH } from '../paths';
import styles from './AuthForm.module.css';

const WRONG_DATA = 'auth.invalid-credentials';
const FIELDS = ['email', 'password'] as const;

// As the server asks of a sign-in: both fields filled in; the form of the address and the length are its business.
const rules = z.object({
  email: z.string().min(1, { error: 'not-blank' }),
  password: z.string().min(1, { error: 'not-blank' }),
});

type Values = z.infer<typeof rules>;

export default function SignInPage() {
  const { t, i18n } = useTranslation('auth');
  // The refusals are common to every form.
  const common = i18n.getFixedT(null, 'common');
  const refusalId = useId();
  const signIn = useSignIn();
  const signingIn = useOnItsWay('sign-in') || signIn.isPending;
  const shown = useShownRefusal('sign-in');
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    resetField,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    defaultValues: { email: '', password: '' },
  });

  // The server has signed the user in, but the browser has not kept the session: the user is told what to do.
  const { search } = useLocation();
  const client = useQueryClient();
  const notKept = useAcceptedAction() === 'sign-in' && !signIn.isPending && nobodyIsKnown(client);

  const fields = useClosedWhileSending();
  useNotSentAfterLeaving('sign-in', () => {
    signIn.reset();
    fields.openWithoutAnAnswer();
  });

  const send = handleSubmit((values) => {
    // A sign-in sent from this page opened earlier is still on its way: one is sent at a time.
    if (!askOnce('sign-in')) {
      return;
    }
    fields.close();
    signIn.mutate(values, {
      onSuccess: fields.open,
      onError: (error) => {
        fields.open();
        const refusal = applyRefusal(error, setError, FIELDS);
        if (refusal === null) {
          return;
        }
        shown.show(refusal);
        // As on the frames of a wrong password and of a pause: the password is typed again.
        resetField('password');
        if (refusal.code === WRONG_DATA) {
          setFocus('password');
        }
      },
    });
  });

  const line =
    (shown.refusal && refusalText(shown.refusal, common, i18n.language)) ||
    (notKept ? t('signIn.notKept') : null);
  const marked = shown.refusal?.code === WRONG_DATA ? refusalId : undefined;
  const emailField = register('email');
  const passwordField = register('password');

  return (
    <>
      <PageHeading>{t('signIn.title')}</PageHeading>
      <form
        noValidate
        className={styles.form}
        onSubmit={(event) => {
          // A new try starts without the refusal of the last one.
          shown.clear();
          rememberTheAcceptedAction(null);
          void send(event);
        }}
      >
        <ClosedFields closed={fields.closed}>
          <TextField
            label={t('signIn.email')}
            type="email"
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            error={errors.email && fieldErrorText(t, 'email', errors.email.message)}
            markedBy={marked}
            {...emailField}
          />
          <div className={styles.lines}>
            <PasswordField
              label={t('signIn.password')}
              error={errors.password && fieldErrorText(t, 'password', errors.password.message)}
              markedBy={marked}
              {...passwordField}
            />
            {line ? <FormRefusal id={refusalId} text={line} /> : null}
          </div>
        </ClosedFields>
        <div className={styles.link}>
          <TextLink to={{ pathname: FORGOT_PASSWORD_PATH, search: keptReturn(search) }}>
            {t('signIn.forgot')}
          </TextLink>
        </div>
        <MainActions>
          <Button variant="main" type="submit" disabled={signingIn || shown.waiting}>
            {signingIn ? t('common:busy.signIn') : t('signIn.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}
