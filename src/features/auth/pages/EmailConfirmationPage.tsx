import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { useConfirmEmail, useLetterAgain } from '../../../shared/services/emailConfirmation';
import { isShownByTheForm } from '../../../shared/services/formRefusals';
import {
  askOnce,
  isAskedFor,
  ofTheLink,
  type ResultOfALink,
  useResultOfTheLink,
} from '../../../shared/services/actions';
import { useLetterLink } from '../../../shared/services/linkValue';
import { useMe } from '../../../shared/services/me';
import {
  NO_SESSION_TO_END,
  type Refusal,
  refusalOf,
  refusalText,
} from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import { isAPause, useShownRefusal } from '../../../shared/services/shownRefusal';
import { LinkMissing } from '../components/LinkMissing';
import styles from './AuthForm.module.css';

const ALREADY_CONFIRMED = 'user.email-already-confirmed';
const LINK_USED = 'auth.link-used';
const BAD_REQUEST = 400;

// Again: the refusal names nothing wrong with the link, so the same link may be tried once more.
type Reason = { text: string; done: boolean; again?: boolean };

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
  // A pause is shown while it lasts, by its own count.
  if (isAPause(refusal)) {
    return null;
  }
  if (confirmed === true && refusal.code === LINK_USED) {
    const text = refusalText({ code: ALREADY_CONFIRMED, waitSeconds: null }, common);
    return { text, done: true };
  }
  return {
    text: refusalText(refusal, common),
    done: false,
    again: refusal.code === NO_SESSION_TO_END,
  };
}

// After a change of the user meanwhile the result names only the address of the letter, not the user's own.
function Confirmed({ sameSession }: { sameSession: boolean }) {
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

// A link opened during a pause waits on this page only, so nothing here leads away from it.
function Held({ refusal }: { refusal: Refusal }) {
  const { t, i18n } = useTranslation('auth');
  const pause = refusalText(refusal, i18n.getFixedT(null, 'common'));
  return <FormRefusal text={`${pause} ${t('emailConfirmation.held')}`} />;
}

type Shown = {
  last: ResultOfALink | null;
  pause: ReturnType<typeof useShownRefusal>;
  onAgain: (() => void) | null;
};

// What has come of the link. After a change of the user the state of the user's own address says nothing of it.
function Result({ last, pause, onAgain }: Shown) {
  const { t, i18n } = useTranslation('auth');
  const ownAddress = useMe().data?.emailConfirmed;
  const reason = useReason(last?.failure, last?.sameSession ? ownAddress : undefined);
  if (last?.step === 'done') {
    return <Confirmed sameSession={last.sameSession} />;
  }
  if (last?.step === 'waiting' || last?.step === 'sent') {
    return <LoadingPlaceholder label={t('emailConfirmation.checking')} />;
  }
  if (reason !== null && !reason.again) {
    return <Refused reason={reason.text} done={reason.done} />;
  }
  if (pause.waiting && pause.refusal !== null) {
    const common = i18n.getFixedT(null, 'common');
    return <Refused reason={refusalText(pause.refusal, common)} done={false} />;
  }
  if (onAgain === null) {
    return (
      <>
        {reason === null ? null : <FormRefusal text={reason.text} />}
        <LinkMissing />
      </>
    );
  }
  // No answer or a failure of the server, told above the page: the same link is tried again.
  return (
    <>
      {reason === null ? null : <FormRefusal text={reason.text} />}
      <MainActions>
        <Button variant="main" onClick={onAgain}>
          {t('common:errors.page.tryAgain')}
        </Button>
      </MainActions>
    </>
  );
}

export default function EmailConfirmationPage() {
  const { t } = useTranslation('auth');
  const { id, value } = useLetterLink();
  // The result belongs to the link: it is shown also when the page opens anew in the same entry of the history.
  const last = useResultOfTheLink('email-confirmation', id);
  const { mutate } = useConfirmEmail();
  // The pause is of every link of the kind: a link opened meanwhile is checked once it is over.
  const pause = useShownRefusal(ofTheLink('email-confirmation', ''));
  const held = value !== null && last === null && pause.waiting ? pause.refusal : null;
  const check = useCallback(() => {
    // Asked once for the link, also when the effects run twice while the code is being written.
    if (id === null || value === null) {
      return;
    }
    if (askOnce(ofTheLink('email-confirmation', id), value)) {
      mutate({ link: id, value });
    }
  }, [mutate, id, value]);

  useEffect(() => {
    // The answer may have come between the drawing and this moment: a link that has its result is not sent again.
    if (held === null && !isAskedFor(ofTheLink('email-confirmation', String(id)))) {
      check();
    }
  }, [check, held, id]);

  return (
    <div className={styles.form}>
      <PageHeading>{t('emailConfirmation.title')}</PageHeading>
      {held !== null ? (
        <Held key={id} refusal={held} />
      ) : value !== null && last === null ? (
        <LoadingPlaceholder label={t('emailConfirmation.checking')} />
      ) : (
        <Result last={last} pause={pause} onAgain={value === null ? null : check} />
      )}
    </div>
  );
}
