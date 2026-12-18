import { zodResolver } from '@hookform/resolvers/zod';
import { type ReactNode, useId } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { NewPasswordField } from '../../../shared/components/NewPasswordField';
import { PasswordField } from '../../../shared/components/PasswordField';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { passwordRuleState } from '../../../shared/services/passwordRule';
import { PROFILE_PATH } from '../paths';
import { useChangePassword } from '../services/profile';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile } from '../services/saved';
import { ChangeScreen } from './ChangeScreen';
import styles from './PasswordForm.module.css';

const FIELDS = ['currentPassword', 'password'] as const;

// The same rule as the line under the new password, so a password the server refuses for its length is not sent.
const rules = z.object({
  currentPassword: z.string().min(1, { error: 'not-blank' }),
  password: z.string().superRefine((password, context) => {
    const state = passwordRuleState(password);
    if (state !== 'fits') {
      context.addIssue({ code: 'custom', message: state });
    }
  }),
});

type Values = z.infer<typeof rules>;

// The line under a new password is already its rule: an empty or short password is told with its words.
const RULE_TEXT = new Map([
  ['empty', 'password.rule.min'],
  ['short', 'password.rule.min'],
  ['long', 'password.rule.max'],
]);

type PasswordFormProps = {
  // On a computer the form opens in the row of the profile, with Cancel beside the button, as on the frame ProfileDesktop.
  inline?: boolean;
};

export function PasswordForm({ inline = false }: PasswordFormProps) {
  const { t } = useTranslation('profile');
  const change = useChangePassword();
  const back = useBackToTheProfile();
  const navigate = useNavigate();
  const refusalId = useId();
  const headingId = useId();
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    defaultValues: { currentPassword: '', password: '' },
  });
  const refusal = useRefusalLine(setError, FIELDS);

  const send = handleSubmit((values) => {
    refusal.clear();
    change.mutate(values, { onSuccess: () => back(t('password.saved')), onError: refusal.take });
  });

  const message = errors.password?.message;
  const rule = message === undefined ? undefined : RULE_TEXT.get(message);
  const passwordError =
    message === undefined
      ? undefined
      : rule === undefined
        ? fieldErrorText(t, 'password', message)
        : t(`common:${rule}`);
  const currentPassword = register('currentPassword');
  const fields: ReactNode = (
    <>
      <PasswordField
        label={t('currentPassword')}
        error={
          errors.currentPassword &&
          fieldErrorText(t, 'currentPassword', errors.currentPassword.message)
        }
        markedBy={refusal.line ? refusalId : undefined}
        {...currentPassword}
      />
      <div className={styles.lines}>
        <Controller
          name="password"
          control={control}
          render={({ field }) => (
            <NewPasswordField
              label={t('password.new')}
              autoComplete="new-password"
              error={passwordError}
              markedBy={refusal.line ? refusalId : undefined}
              {...field}
            />
          )}
        />
        {refusal.line ? <FormRefusal id={refusalId} text={refusal.line} /> : null}
      </div>
    </>
  );

  if (!inline) {
    return (
      <ChangeScreen
        title={t('rows.password')}
        busy={change.isPending}
        waiting={refusal.waiting}
        submit={t('password.submit')}
        onSubmit={(event) => void send(event)}
      >
        {fields}
      </ChangeScreen>
    );
  }
  return (
    <form
      noValidate
      aria-labelledby={headingId}
      className={styles.inline}
      onSubmit={(event) => void send(event)}
    >
      <h2 id={headingId} className={styles.heading}>
        {t('rows.password')}
      </h2>
      {fields}
      <div className={styles.buttons}>
        <Button variant="main" type="submit" disabled={change.isPending || refusal.waiting}>
          {change.isPending ? t('common:busy.save') : t('password.submit')}
        </Button>
        <Button variant="secondary" onClick={() => void navigate(PROFILE_PATH)}>
          {t('common:cancel')}
        </Button>
      </div>
    </form>
  );
}
