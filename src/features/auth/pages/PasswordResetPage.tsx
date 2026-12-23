import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { ClosedFields } from '../../../shared/components/ClosedFields';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { NewPasswordField } from '../../../shared/components/NewPasswordField';
import { PageHeading } from '../../../shared/components/PageHeading';
import { TextLink } from '../../../shared/components/TextLink';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import {
  applyRefusal,
  fieldErrorText,
  isShownByTheForm,
} from '../../../shared/services/formRefusals';
import {
  askOnce,
  linkOnItsWay,
  ofTheLink,
  useOnItsWay,
  useResultOfTheLink,
} from '../../../shared/services/actions';
import { leadsToAnotherLink, useLetterLink } from '../../../shared/services/linkValue';
import { useNotSentAfterLeaving } from '../../../shared/services/owner';
import { passwordRuleState } from '../../../shared/services/passwordRule';
import { useMe } from '../../../shared/services/me';
import { refusalOf, refusalText } from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { isAPause, useShownRefusal } from '../../../shared/services/shownRefusal';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import { FORGOT_PASSWORD_PATH } from '../paths';
import { LinkMissing } from '../components/LinkMissing';
import { SignInForAGuest } from '../components/SignInForAGuest';
import { useResetPassword, useSignInAfterTheCheck } from '../services/passwordReset';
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

// The refusals of the link itself: the same password by the same link is refused again.
const LINK_CODES = new Set(['auth.link-expired', 'auth.link-used']);

function errorOf(error: unknown, field: 'value' | 'password'): string | null {
  if (!isApiError(error) || error.status !== BAD_REQUEST) {
    return null;
  }
  return error.problem?.errors?.find((pair) => pair.field === field)?.code ?? null;
}

// The same letter opened again while its password is on its way: the password goes once, for both entries.
const sameLetterOnItsWay = (value: string) => linkOnItsWay('password-reset', value);

type Reason = { about: 'link' | 'password'; text: string };

function useTextOfThePassword(): (code: string) => string {
  const { t } = useTranslation('auth');
  return (code) => {
    const rule = RULE_TEXT.get(code);
    return rule === undefined ? fieldErrorText(t, 'password', code) : t(`common:${rule}`);
  };
}

// Why the new password was not saved, and whose fault it is: only a refused link needs a new one.
function useReason(failure: unknown): Reason | null {
  const { t, i18n } = useTranslation('auth');
  const textOfThePassword = useTextOfThePassword();
  const ofTheValue = errorOf(failure, 'value');
  if (ofTheValue !== null) {
    return { about: 'link', text: fieldErrorText(t, 'value', ofTheValue) };
  }
  const ofThePassword = errorOf(failure, 'password');
  if (ofThePassword !== null) {
    return { about: 'password', text: textOfThePassword(ofThePassword) };
  }
  const refusal = isApiError(failure) && isShownByTheForm(failure) ? refusalOf(failure) : null;
  // A pause is shown while it lasts, by its own count.
  if (refusal === null || refusal.code === null || isAPause(refusal)) {
    return null;
  }
  return {
    about: LINK_CODES.has(refusal.code) ? 'link' : 'password',
    text: refusalText(refusal, i18n.getFixedT(null, 'common')),
  };
}

type Kept = {
  link: string;
  // What the answer "who am I" after the new password said: a user, nobody, or nothing, as when it failed.
  signedIn: boolean | null;
  sameSession: boolean;
};

function SignInAfterTheCheck({ link }: { link: string }) {
  const { t } = useTranslation('auth');
  const { checking, signIn } = useSignInAfterTheCheck(link);
  return (
    <>
      {checking ? <LoadingPlaceholder /> : null}
      <Button variant="main" disabled={checking} onClick={() => void signIn()}>
        {t('resetPassword.signIn')}
      </Button>
    </>
  );
}

// A link of another account: the user stays signed in to the own account and has the menu of the sections.
// That a session is kept is said only when the answer after the new password has named a user,
// or when a user has signed in since, which the page reads when it is drawn.
function PasswordChanged({ link, signedIn, sameSession }: Kept) {
  const { t } = useTranslation('auth');
  const user = useMe().data;
  if (user && (signedIn === true || !sameSession)) {
    return (
      <>
        <PageHeading>{t('resetPassword.title')}</PageHeading>
        <FormRefusal text={t('resetPassword.doneSignedIn')} done />
      </>
    );
  }
  return (
    <>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <FormRefusal text={t('resetPassword.done')} done />
      <MainActions>
        {user ? (
          // The sign-in would lead the user shown back to the sections: who is signed in is checked first.
          <SignInAfterTheCheck link={link} />
        ) : (
          <ButtonLink to={SIGN_IN_PATH} main>
            {t('resetPassword.signIn')}
          </ButtonLink>
        )}
      </MainActions>
    </>
  );
}

function LinkRefused({ text }: { text: string }) {
  const { t } = useTranslation('auth');
  return (
    <div className={styles.form}>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <div className={styles.lines}>
        <FormRefusal text={text} />
        <div className={styles.link}>
          <TextLink to={FORGOT_PASSWORD_PATH}>{t('resetPassword.requestNew')}</TextLink>
        </div>
      </div>
      <SignInForAGuest />
    </div>
  );
}

// The page without the value: neither the password nor the link is kept, so after a refusal of the password
// the reason stays and the same letter is opened again.
function WithoutTheValue({ link, failure }: { link: string | null; failure: unknown }) {
  const { t, i18n } = useTranslation('auth');
  const reason = useReason(failure);
  const pause = useShownRefusal(ofTheLink('password-reset', link ?? ''));
  const line = pause.waiting ? pause.refusal : null;
  if (reason?.about === 'link') {
    return <LinkRefused text={reason.text} />;
  }
  return (
    <div className={styles.form}>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      {reason === null ? null : <FormRefusal text={reason.text} />}
      {line === null ? null : (
        <FormRefusal text={refusalText(line, i18n.getFixedT(null, 'common'))} />
      )}
      <LinkMissing />
    </div>
  );
}

function PasswordOnItsWay() {
  const { t } = useTranslation('auth');
  return (
    <>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <LoadingPlaceholder label={t('common:busy.save')} />
    </>
  );
}

function PasswordResetForm({ link, value }: { link: string; value: string }) {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  const action = ofTheLink('password-reset', link);
  const reset = useResetPassword(link);
  const onItsWay = useOnItsWay(action);
  const textOfThePassword = useTextOfThePassword();
  const reason = useReason(useResultOfTheLink('password-reset', link)?.failure);
  const shown = useShownRefusal(action);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(rules), defaultValues: { password: '' } });

  const fields = useClosedWhileSending();
  useNotSentAfterLeaving(
    action,
    () => {
      reset.reset();
      fields.openWithoutAnAnswer();
    },
    // Another letter opens at the same address: the password typed for this one does not go after it is chosen.
    (to) => leadsToAnotherLink(to, { id: link, value }),
  );

  const send = handleSubmit(({ password }) => {
    if (!askOnce(action, value)) {
      return;
    }
    shown.clear();
    fields.close();
    reset.mutate(
      { value, password },
      {
        onError: (error) => {
          fields.open();
          const refusal = applyRefusal(error, setError, FIELDS);
          if (refusal !== null) {
            shown.show(refusal);
          }
        },
      },
    );
  });

  if (reason?.about === 'link') {
    return <LinkRefused text={reason.text} />;
  }
  // Sent from this letter opened before: its form is not offered again until the answer comes.
  if (onItsWay && !reset.isPending) {
    return <PasswordOnItsWay />;
  }

  const message = errors.password?.message;
  const error = message === undefined ? undefined : textOfThePassword(message);
  // A refusal of the password sent from this letter opened before: here nothing else tells it.
  const refusedBefore = reset.isIdle ? reason?.text : undefined;
  const line = (shown.refusal && refusalText(shown.refusal, common)) || refusedBefore;

  return (
    <>
      <PageHeading>{t('resetPassword.title')}</PageHeading>
      <form noValidate className={styles.form} onSubmit={(event) => void send(event)}>
        <div className={styles.lines}>
          <ClosedFields closed={fields.closed}>
            <Controller
              name="password"
              control={control}
              render={({ field }) => (
                <NewPasswordField label={t('resetPassword.password')} error={error} {...field} />
              )}
            />
          </ClosedFields>
          {line ? <FormRefusal text={line} /> : null}
        </div>
        <MainActions>
          <Button variant="main" type="submit" disabled={reset.isPending || shown.waiting}>
            {reset.isPending ? t('common:busy.save') : t('resetPassword.submit')}
          </Button>
        </MainActions>
      </form>
    </>
  );
}

export default function PasswordResetPage() {
  const { id, value } = useLetterLink(sameLetterOnItsWay);
  // The result belongs to the link: it is shown also when the page opens anew in the same entry of the history.
  const last = useResultOfTheLink('password-reset', id);
  if (id !== null && last?.step === 'done') {
    return <PasswordChanged link={id} signedIn={last.signedIn} sameSession={last.sameSession} />;
  }
  if (id !== null && value !== null) {
    // Another link opens the form anew: nothing typed, refused or saved for the last link stays.
    return <PasswordResetForm key={id} link={id} value={value} />;
  }
  if (last?.step === 'waiting' || last?.step === 'sent') {
    return <PasswordOnItsWay />;
  }
  return <WithoutTheValue link={id} failure={last?.failure} />;
}
