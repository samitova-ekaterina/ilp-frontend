import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigation } from 'react-router';
import { z } from 'zod';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LeadTo } from '../../../shared/components/LeadTo';
import { PasswordField } from '../../../shared/components/PasswordField';
import { TextField } from '../../../shared/components/TextField';
import { emailRule } from '../../../shared/services/emailAddress';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { useMe } from '../../../shared/services/me';
import { CHANGED_ELSEWHERE } from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { ChangeScreen } from '../components/ChangeScreen';
import styles from '../components/ChangeScreen.module.css';
import { PROFILE_PATH } from '../paths';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { chosenAddress } from '../../../shared/services/openAddress';
import { isTheSameAddress, isThePage } from '../../../shared/services/thePage';
import { useNotSentAfterLeaving } from '../../../shared/services/owner';
import { useCorrectEmail } from '../services/profile';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile } from '../services/saved';

const FIELDS = ['email', 'currentPassword'] as const;
// The address belongs to another account or was corrected in another tab: said under the field of the address,
// not under the last field.
const ABOUT_THE_ADDRESS = ['user.email-taken', CHANGED_ELSEWHERE];

function isAboutTheAddress(reason: string | undefined): reason is string {
  return reason !== undefined && ABOUT_THE_ADDRESS.includes(reason);
}

const rules = z.object({
  email: emailRule,
  currentPassword: z.string().min(1, { error: 'not-blank' }),
});

type Values = z.infer<typeof rules>;

function EmailForm() {
  const { t } = useTranslation('profile');
  const correct = useCorrectEmail();
  const onItsWay = useOnItsWay('email');
  const back = useBackToTheProfile();
  const refusalId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(rules),
    defaultValues: { email: '', currentPassword: '' },
  });
  const refusal = useRefusalLine(setError, FIELDS, 'email');
  const fields = useClosedWhileSending();
  useNotSentAfterLeaving('email', () => {
    correct.reset();
    fields.openWithoutAnAnswer();
  });

  const send = handleSubmit((values) => {
    if (!askOnce('email')) {
      return;
    }
    refusal.clear();
    fields.close();
    correct.mutate(values, {
      onSuccess: () => {
        fields.open();
        back();
      },
      onError: (error) => {
        fields.open();
        const reason = isApiError(error) ? error.problem?.code : undefined;
        if (isAboutTheAddress(reason)) {
          setError('email', { type: 'server', message: reason }, { shouldFocus: true });
          return;
        }
        refusal.take(error);
      },
    });
  });

  const emailError = isAboutTheAddress(errors.email?.message)
    ? t(`common:refusals.${errors.email.message}`)
    : errors.email && fieldErrorText(t, 'email', errors.email.message);
  const email = register('email');
  const currentPassword = register('currentPassword');
  return (
    <ChangeScreen
      title={t('rows.email')}
      intro={t('email.text')}
      busy={correct.isPending || onItsWay}
      closed={fields.closed}
      waiting={refusal.waiting}
      onSubmit={(event) => void send(event)}
    >
      <TextField
        label={t('email.field')}
        type="email"
        autoComplete="email"
        spellCheck={false}
        autoCapitalize="none"
        error={emailError}
        {...email}
      />
      <div className={styles.lines}>
        <PasswordField
          label={t('currentPassword')}
          autoComplete="current-password"
          error={
            errors.currentPassword &&
            fieldErrorText(t, 'currentPassword', errors.currentPassword.message)
          }
          markedBy={refusal.line ? refusalId : undefined}
          {...currentPassword}
        />
        {refusal.line ? <FormRefusal id={refusalId} text={refusal.line} /> : null}
      </div>
    </ChangeScreen>
  );
}

// Only an address that is not confirmed yet can be corrected; a confirmed one leads back to the profile,
// unless the user has chosen another page by then.
export default function EmailPage() {
  const me = useMe();
  const { pathname } = useLocation();
  // The page is drawn anew when a way is given up; where the user goes is known a moment earlier, in the press.
  useNavigation();
  const next = chosenAddress() ?? pathname;
  // The way back to the profile is the one this page takes itself.
  const leaving = !isTheSameAddress(next, pathname) && !isThePage(next, PROFILE_PATH);
  const confirmed = me.data?.emailConfirmed === true;
  // A form already open stays until the chosen page opens; one that is not on the screen does not come for that moment.
  const [formOpen, setFormOpen] = useState(false);
  const formStays = !confirmed || (leaving && formOpen);
  if (formOpen !== formStays) {
    setFormOpen(formStays);
  }
  if (formStays) {
    return <EmailForm />;
  }
  return leaving ? null : <LeadTo to={PROFILE_PATH} />;
}
