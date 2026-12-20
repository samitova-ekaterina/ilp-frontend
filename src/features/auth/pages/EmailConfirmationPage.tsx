import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import {
  useConfirmedInThisSession,
  useConfirmEmail,
  useSendConfirmationLetter,
} from '../../../shared/services/emailConfirmation';
import { isShownByTheForm } from '../../../shared/services/formRefusals';
import { useLinkValue } from '../../../shared/services/linkValue';
import { useMe } from '../../../shared/services/me';
import { refusalOf, refusalText } from '../../../shared/services/refusals';
import { isApiError } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import styles from './AuthForm.module.css';

const ALREADY_CONFIRMED = 'user.email-already-confirmed';
const BAD_REQUEST = 400;

// The server answers a link of an address confirmed already as a used link: the state of the user tells which it is.
function useReason(error: unknown, confirmed: boolean | undefined): string | null {
  const { t, i18n } = useTranslation('auth');
  const common = i18n.getFixedT(null, 'common');
  // No answer or a failure of the server is no fault of the link: the common handler tells it.
  if (!isApiError(error) || !isShownByTheForm(error)) {
    return null;
  }
  if (confirmed === true) {
    return refusalText({ code: ALREADY_CONFIRMED, waitSeconds: null }, common, i18n.language);
  }
  // The value is the only field of the request: a refusal of the request is a refusal of the link.
  if (error.status === BAD_REQUEST) {
    return t('fields.value.unknown');
  }
  return refusalText(refusalOf(error) ?? { code: null, waitSeconds: null }, common, i18n.language);
}

function Confirmed() {
  const { t } = useTranslation('auth');
  const user = useMe().data ?? null;
  // A link of another account: the address of the letter is confirmed, the own one is not.
  const ofAnotherAccount = user?.emailConfirmed === false;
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

function Confirmation({ value }: { value: string }) {
  const { t } = useTranslation('auth');
  const confirm = useConfirmEmail();
  const sendAgain = useSendConfirmationLetter();
  const me = useMe();
  const user = me.data ?? null;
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
    return <Confirmed />;
  }
  if (confirm.isError && reason !== null) {
    return (
      <>
        <FormRefusal text={reason} done={user?.emailConfirmed === true} />
        {user === null ? (
          <MainActions>
            <ButtonLink to={SIGN_IN_PATH} main>
              {t('emailConfirmation.signIn')}
            </ButtonLink>
          </MainActions>
        ) : user.emailConfirmed ? null : (
          <MainActions>
            <Button
              variant="main"
              disabled={sendAgain.isPending}
              onClick={() => sendAgain.mutate()}
            >
              {sendAgain.isPending ? t('common:busy.send') : t('emailConfirmation.sendAgain')}
            </Button>
          </MainActions>
        )}
      </>
    );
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

export default function EmailConfirmationPage() {
  const { t } = useTranslation('auth');
  const value = useLinkValue();
  // The link is used: after the page has opened anew without it, its result is still shown in the same session.
  const confirmed = useConfirmedInThisSession();
  let content = <p className={styles.text}>{t('link.missing')}</p>;
  if (value !== null) {
    // Another link is confirmed anew: the result of the last link does not stay.
    content = <Confirmation key={value} value={value} />;
  } else if (confirmed) {
    content = <Confirmed />;
  }
  return (
    <div className={styles.form}>
      <PageHeading>{t('emailConfirmation.title')}</PageHeading>
      {content}
    </div>
  );
}
