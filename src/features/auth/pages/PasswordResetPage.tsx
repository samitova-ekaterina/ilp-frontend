import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { ClosedFields } from '../../../shared/components/ClosedFields';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { MainActions } from '../../../shared/components/MainActions';
import { NewPasswordField } from '../../../shared/components/NewPasswordField';
import { PageHeading } from '../../../shared/components/PageHeading';
import { TextLink } from '../../../shared/components/TextLink';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { applyRefusal, fieldErrorText } from '../../../shared/services/formRefusals';
import { useLinkValue } from '../../../shared/services/linkValue';
import { passwordRuleState } from '../../../shared/services/passwordRule';
import { refusalText } from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import { FORGOT_PASSWORD_PATH } from '../paths';
import { useResetPassword } from '../services/passwordReset';
import styles from './AuthForm.module.css';

const FIELDS = ['password'] as const;
const BAD_REQUEST = 400;

// The same rule as the line under the field, so that a password the server refuses for its length is not sent.
const rules = z.object({
  password: z.string().superRefine((password, context) => {
    const state = passwordRuleState(password);
    if (state !== 'fits') {
      context.addIssue({ code: 'custom', message: state === 'empty' ? 'not-blank' : state });
    }
  }),
});

type Values = z.infer<typeof rules>;

// The line under a new password is already the rule; an error of length says the same words.
const RULE_TEXT = new Map([
  ['short', 'password.rule.min'],
  ['long', 'password.rule.max'],
]);

// A link the server cannot use: its value is unknown, or the link has expired or was used.
function linkFaultOf(error: unknown): string | null {
  if (!isApiError(error) || error.status !== BAD_REQUEST) {
    return null;
  }
  return error.problem?.errors?.find((pair) => pair.field === 'value')?.code ?? null;
}

function NoLink() {
  const { t } = useTranslation('auth');
  return (
    <>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <p className={styles.text}>{t('link.missing')}</p>
    </>
  );
}

function PasswordResetForm({ value }: { value: string }) {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  const reset = useResetPassword();
  const [linkFault, setLinkFault] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(rules), defaultValues: { password: '' } });

  const fields = useClosedWhileSending();

  const send = handleSubmit(({ password }) => {
    fields.close();
    reset.mutate(
      { value, password },
      {
        onSuccess: fields.open,
        onError: (error) => {
          fields.open();
          const unknown = linkFaultOf(error);
          if (unknown !== null) {
            setLinkFault(fieldErrorText(t, 'value', unknown));
            return;
          }
          const refusal = applyRefusal(error, setError, FIELDS);
          if (refusal !== null) {
            setLinkFault(refusalText(refusal, common, i18n.language));
          }
        },
      },
    );
  });

  // A link of another account: the user stays signed in to the own account and has the menu of the sections.
  if (reset.isSuccess && reset.data) {
    return (
      <>
        <PageHeading>{t('resetPassword.title')}</PageHeading>
        <FormRefusal text={t('resetPassword.doneSignedIn')} done />
      </>
    );
  }
  if (reset.isSuccess) {
    return (
      <>
        <PageHeading>{t('resetPassword.title')}</PageHeading>
        <FormRefusal text={t('resetPassword.done')} done />
        <MainActions>
          <ButtonLink to={SIGN_IN_PATH} main>
            {t('resetPassword.signIn')}
          </ButtonLink>
        </MainActions>
      </>
    );
  }

  if (linkFault !== null) {
    return (
      <>
        <PageHeading>{t('resetPassword.title')}</PageHeading>
        <div className={styles.lines}>
          <FormRefusal text={linkFault} />
          <div className={styles.link}>
            <TextLink to={FORGOT_PASSWORD_PATH}>{t('resetPassword.requestNew')}</TextLink>
          </div>
        </div>
      </>
    );
  }

  const message = errors.password?.message;
  const rule = message === undefined ? undefined : RULE_TEXT.get(message);
  const error =
    message === undefined
      ? undefined
      : rule === undefined
        ? fieldErrorText(t, 'password', message)
        : t(`common:${rule}`);

  return (
    <>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <form noValidate className={styles.form} onSubmit={(event) => void send(event)}>
        <ClosedFields closed={fields.closed}>
          <Controller
            name="password"
            control={control}
            render={({ field }) => (
              <NewPasswordField label={t('resetPassword.password')} error={error} {...field} />
            )}
          />
        </ClosedFields>
        <MainActions>
          <Button variant="main" type="submit" disabled={reset.isPending}>
            {reset.isPending ? t('common:busy.save') : t('resetPassword.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}

export default function PasswordResetPage() {
  const value = useLinkValue();
  // Another link opens the form anew: nothing typed, refused or saved for the last link stays.
  return value === null ? <NoLink /> : <PasswordResetForm key={value} value={value} />;
}
