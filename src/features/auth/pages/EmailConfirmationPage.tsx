import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { useConfirmEmail, useLetterAgain } from '../../../shared/services/emailConfirmation';
import { isShownByTheForm } from '../../../shared/services/formRefusals';
import { useLastAttempt } from '../../../shared/services/letterAttempts';
import { useLinkValue } from '../../../shared/services/linkValue';
import { useMe } from '../../../shared/services/me';
import { refusalOf, refusalText } from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import styles from './AuthForm.module.css';

const ALREADY_CONFIRMED = 'user.email-already-confirmed';
const LINK_USED = 'auth.link-used';
const BAD_REQUEST = 400;

type Reason = { text: string; done: boolean };

// The server answers a link of an address confirmed already as a used link: the state of the user tells which it is.
// An expired or unknown link is refused for its own reason, also for a user whose address is confirmed.
function useReason(error: unknown, confirmed: boolean | undefined): Reason | null {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  // No answer or a failure of the server is no fault of the link: the common handler tells it.
  if (!isApiError(error) || !isShownByTheForm(error)) {
    return null;
  }
  // The value is the only field of the request: a refusal of the request is a refusal of the link.
  if (error.status === BAD_REQUEST) {
    return { text: t('fields.value.unknown'), done: false };
  }
  const refusal = refusalOf(error) ?? { code: null, waitSeconds: null };
  if (confirmed === true && refusal.code === LINK_USED) {
    const text = refusalText({ code: ALREADY_CONFIRMED, waitSeconds: null }, common, i18n.language);
    return { text, done: true };
  }
  return { text: refusalText(refusal, common, i18n.language), done: false };
}

// After a change of the user meanwhile the result names only the address of the letter, not the user's own.
function Confirmed({ sameSession = true }: { sameSession?: boolean }) {
  const { t } = useTranslation('auth');
  const user = useMe().data ?? null;
  // A link of another account: the address of the letter is confirmed, the own one is not.
  const ofAnotherAccount = user?.emailConfirmed === false || !sameSession;
  return (
    <>
      <FormRefusal
        text={t(ofAnotherAccount ? 'emailConfirmation.doneForLetter' : 'emailConfirmation.done')}
        done
      />
      {user === null ? (
        <MainActions>
          <ButtonLink to={SIGN_IN_PATH} main>
            {t('emailConfirmation.signIn')}
          </ButtonLink>
        </MainActions>
      ) : null}
    </>
  );
}

// A link the server has refused: its reason, and the way on - the sign-in for a guest, a new letter for a user.
function Refused({ reason, done }: { reason: string; done: boolean }) {
  const { t } = useTranslation('auth');
  const letter = useLetterAgain();
  const user = useMe().data ?? null;
  return (
    <>
      <FormRefusal text={reason} done={done} />
      {user === null ? (
        <MainActions>
          <ButtonLink to={SIGN_IN_PATH} main>
            {t('emailConfirmation.signIn')}
          </ButtonLink>
        </MainActions>
      ) : user.emailConfirmed ? null : (
        <MainActions>
          <Button variant="main" disabled={letter.onItsWay} onClick={letter.ask}>
            {letter.onItsWay ? t('common:busy.send') : t('emailConfirmation.sendAgain')}
          </Button>
        </MainActions>
      )}
    </>
  );
}

function Confirmation({ value }: { value: string }) {
  const { t } = useTranslation('auth');
  const confirm = useConfirmEmail();
  const last = useLastAttempt('email-confirmation', useLocation().key);
  const user = useMe().data ?? null;
  // The value is sent once, also when the effects run twice while the code is being written.
  const asked = useRef(false);
  const { mutate } = confirm;

  useEffect(() => {
    if (!asked.current) {
      asked.current = true;
      mutate(value);
    }
  }, [mutate, value]);

  const reason = useReason(confirm.error, user?.emailConfirmed);

  if (confirm.isSuccess) {
    return <Confirmed sameSession={last?.sameSession ?? true} />;
  }
  if (confirm.isError && reason !== null) {
    return <Refused reason={reason.text} done={reason.done} />;
  }
  if (confirm.isError) {
    // No answer or a failure of the server, told above the page: the same link is tried again.
    return (
      <MainActions>
        <Button variant="main" onClick={() => mutate(value)}>
          {t('common:errors.page.tryAgain')}
        </Button>
      </MainActions>
    );
  }
  return <LoadingPlaceholder label={t('emailConfirmation.checking')} />;
}

// The page opened anew without the link: the link has gone from the address, its result stays.
// After a change of the user the state of the user's own address says nothing of the link.
function LastLink({ failure, sameSession }: { failure: unknown; sameSession: boolean }) {
  const { t } = useTranslation('auth');
  const ownAddress = useMe().data?.emailConfirmed;
  const confirmed = sameSession ? ownAddress : undefined;
  const reason = useReason(failure, confirmed);
  return reason === null ? (
    <p className={styles.text}>{t('link.missing')}</p>
  ) : (
    <Refused reason={reason.text} done={reason.done} />
  );
}

export default function EmailConfirmationPage() {
  const { t } = useTranslation('auth');
  const value = useLinkValue();
  // The link is used: after the page has opened anew without it, the result of the last link is still shown.
  const last = useLastAttempt('email-confirmation', useLocation().key);
  let content = <p className={styles.text}>{t('link.missing')}</p>;
  if (value !== null) {
    // Another link is confirmed anew: the result of the last link does not stay.
    content = <Confirmation key={value} value={value} />;
  } else if (last?.state === 'done') {
    content = <Confirmed sameSession={last.sameSession} />;
  } else if (last?.state === 'pending') {
    content = <LoadingPlaceholder label={t('emailConfirmation.checking')} />;
  } else if (last?.state === 'failed') {
    content = <LastLink failure={last.failure} sameSession={last.sameSession} />;
  }
  return (
    <div className={styles.form}>
      <PageHeading>{t('emailConfirmation.title')}</PageHeading>
      {content}
    </div>
  );
}
