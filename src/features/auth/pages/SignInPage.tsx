import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { PasswordField } from '../../../shared/components/PasswordField';
import { TextField } from '../../../shared/components/TextField';
import { applyRefusal, fieldErrorText } from '../../../shared/services/formRefusals';
import { type Refusal, refusalText } from '../../../shared/services/refusals';
import { useSignIn } from '../../../shared/services/session';
import styles from './SignInPage.module.css';

const SECOND = 1000;
const WRONG_DATA = 'auth.invalid-credentials';
const FIELDS = ['email', 'password'] as const;

// As the server asks of a sign-in: both fields filled in; the form of the address and the length are its business.
const rules = z.object({
  email: z.string().min(1, { error: 'not-blank' }),
  password: z.string().min(1, { error: 'not-blank' }),
});

type Values = z.infer<typeof rules>;

type Shown = { refusal: Refusal; until: number | null };

function secondsLeft(until: number): number {
  return Math.ceil((until - Date.now()) / SECOND);
}

export default function SignInPage() {
  const { t, i18n } = useTranslation('auth');
  // The refusals are common to every form.
  const common = i18n.getFixedT(null, 'common');
  const refusalId = useId();
  const signIn = useSignIn();
  const [shown, setShown] = useState<Shown | null>(null);
  const [, setTick] = useState(0);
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

  const until = shown?.until ?? null;
  // The phrase of the pause is counted from the answer and changes every second; at the end the line goes.
  useEffect(() => {
    if (until === null) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (secondsLeft(until) <= 0) {
        setShown(null);
      } else {
        setTick((tick) => tick + 1);
      }
    }, SECOND);
    return () => window.clearInterval(timer);
  }, [until]);

  const send = handleSubmit((values) => {
    signIn.mutate(values, {
      onError: (error) => {
        const refusal = applyRefusal(error, setError, FIELDS);
        if (refusal === null) {
          return;
        }
        const waiting = refusal.waitSeconds;
        setShown({ refusal, until: waiting === null ? null : Date.now() + waiting * SECOND });
        // As on the frames of a wrong password and of a pause: the password is typed again.
        resetField('password');
        if (refusal.code === WRONG_DATA) {
          setFocus('password');
        }
      },
    });
  });

  const wrongData = shown?.refusal.code === WRONG_DATA;
  const waiting = until !== null;
  const line =
    shown &&
    refusalText(
      waiting ? { ...shown.refusal, waitSeconds: Math.max(1, secondsLeft(until)) } : shown.refusal,
      common,
      i18n.language,
    );
  const marked = wrongData ? refusalId : undefined;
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
          setShown(null);
          void send(event);
        }}
      >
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
        <div className={styles.password}>
          <PasswordField
            label={t('signIn.password')}
            error={errors.password && fieldErrorText(t, 'password', errors.password.message)}
            markedBy={marked}
            {...passwordField}
          />
          {line ? <FormRefusal id={refusalId} text={line} /> : null}
        </div>
        <MainActions>
          <Button variant="main" type="submit" disabled={signIn.isPending || waiting}>
            {signIn.isPending ? t('common:busy.signIn') : t('signIn.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}
