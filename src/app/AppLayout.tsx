import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigation } from 'react-router';
import { ActionMessage } from '../shared/components/ActionMessage';
import { ErrorMessage } from '../shared/components/ErrorMessage';
import { LanguageSwitcher } from '../shared/components/LanguageSwitcher';
import { LoadingPlaceholder } from '../shared/components/LoadingPlaceholder';
import { UnderTheHeading } from '../shared/components/PageHeading';
import { ToastList } from '../shared/components/ToastList';
import { chooseLanguage } from '../shared/i18n/i18n';
import { useCurrentRole } from '../shared/services/currentRole';
import { takeTheChangeOfTheLinks } from '../shared/services/learningLinks';
import {
  forgetThePauseOfTheAddressBefore,
  hasMissedAChange,
  noteTheCorrection,
  takeTheChangeOfAnotherTab,
  theUserHasChanged,
  useChangesOfTheUser,
  useMe,
} from '../shared/services/me';
import {
  listenToTheActionsDone,
  listenToTheChangesOfTheLinks,
  listenToTheChangesOfTheProfile,
  listenToTheCorrections,
  listenToTheNewPasswords,
  listenToTheOtherTabs,
} from '../shared/services/otherTabs';
import { noteAnActionDone } from '../shared/services/laterChoices';
import { failureKey } from '../shared/services/request';
import { forgetThePauseOf } from '../shared/services/shownRefusal';
import { arrivedAfterTheSignOut, SIGN_IN_PATH, useSigningOut } from '../shared/services/session';
import { EMAIL_CONFIRMATION_PATH, redirectFor } from './access';
import styles from './AppLayout.module.css';
import { LeadTo } from '../shared/components/LeadTo';
import { EmailConfirmationLine } from './EmailConfirmationLine';
import { GuestMenu } from './GuestMenu';
import { MainMenu } from './MainMenu';
import { StatisticsQuestion } from './StatisticsQuestion';
import { useOpenedRoute } from './openedRoute';
import { StartPlaceholder } from './StartPlaceholder';
import { CONTENT_ID, isThePage } from '../shared/services/thePage';

export function AppLayout() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { pathname, search, hash } = useLocation();
  const { forGuest, forEveryone, ownSignIn, noMenuOnPhone, role } = useOpenedRoute();
  const me = useMe();
  // A page for everyone looks as a page of a guest to a guest and as a page of the sections to a signed-in user.
  const guestLook = forGuest || (forEveryone && me.data === null);
  const unconfirmed =
    me.data?.emailConfirmed === false && !isThePage(pathname, EMAIL_CONFIRMATION_PATH);
  const signingOut = useSigningOut();
  const rememberedRole = useCurrentRole((state) => state.role);
  const rememberedSection = useCurrentRole((state) => state.section);
  const language = me.data?.interfaceLanguage;
  const client = useQueryClient();
  // Each change of the user opens the page anew: a form keeps nothing typed for the earlier user.
  const changesOfTheUser = useChangesOfTheUser();

  useEffect(() => listenToTheOtherTabs(() => void theUserHasChanged(client)), [client]);
  // The own data changed in another tab: a name, a role, a confirmed address, the answer about the statistics.
  useEffect(
    () => listenToTheChangesOfTheProfile(() => void takeTheChangeOfAnotherTab(client)),
    [client],
  );
  // A group left in another tab goes from the list, its open question and the number of the groups here.
  useEffect(
    () => listenToTheChangesOfTheLinks(() => void takeTheChangeOfTheLinks(client)),
    [client],
  );
  // An action done in another tab: the same one still waiting here is not sent over it.
  useEffect(
    () => listenToTheActionsDone((action) => noteAnActionDone(action.done, action.pressedAt)),
    [],
  );
  // The server may have lifted the pause of the sign-in, which a guest waits out here, and ended the session.
  useEffect(
    () =>
      listenToTheNewPasswords(() => {
        forgetThePauseOf('sign-in');
        void takeTheChangeOfAnotherTab(client);
      }),
    [client],
  );
  // The letter may have been opened on another device: a user back at the tab with an address still not confirmed
  // is asked about anew, and so is a user whose change in another tab could not be read here when it was made.
  // For any other change made elsewhere nothing is asked, so most users send nothing here.
  const waitsForTheConfirmation = me.data?.emailConfirmed === false;
  useEffect(() => {
    const onReturn = () => {
      const outOfDate = waitsForTheConfirmation || hasMissedAChange();
      if (outOfDate && document.visibilityState === 'visible') {
        void takeTheChangeOfAnotherTab(client);
      }
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [client, waitsForTheConfirmation]);
  // The own address corrected in another tab: the profile shows the new one and the tab is not started anew.
  // The address is known from the moment it is sent: an answer here may name it before the correction is answered there.
  useEffect(
    () =>
      listenToTheCorrections((correction) => {
        noteTheCorrection(correction);
        if (correction.state === 'accepted') {
          forgetThePauseOfTheAddressBefore(client, correction.address);
          void takeTheChangeOfAnotherTab(client);
        }
      }),
    [client],
  );

  useEffect(() => {
    if (signingOut && forGuest) {
      arrivedAfterTheSignOut();
    }
  }, [signingOut, forGuest]);

  useEffect(() => {
    if (language !== undefined) {
      void chooseLanguage(language);
    }
  }, [language]);

  let page: ReactNode;
  if (me.isPending) {
    page = <StartPlaceholder />;
  } else if (me.isError) {
    page = me.isFetching ? (
      <LoadingPlaceholder />
    ) : (
      <ErrorMessage
        title={t('errors.page.title')}
        reason={t(failureKey(me.error))}
        action={{ label: t('errors.page.tryAgain'), onAction: () => void me.refetch() }}
      />
    );
  } else if (signingOut && !forGuest) {
    // A user who signs out goes to the sign-in page itself: no return address is added on the way.
    page = (
      <>
        <LoadingPlaceholder />
        <LeadTo to={SIGN_IN_PATH} />
      </>
    );
  } else {
    const address = redirectFor(
      me.data,
      { pathname, search, hash, forGuest, forEveryone, role },
      { role: rememberedRole, section: rememberedSection },
    );
    page =
      address === null ? (
        <>
          {navigation.state === 'loading' ? (
            <div className={styles.nextPage}>
              <LoadingPlaceholder />
            </div>
          ) : null}
          <Suspense fallback={<LoadingPlaceholder />}>
            <Outlet key={changesOfTheUser} />
          </Suspense>
        </>
      ) : (
        <>
          <LoadingPlaceholder />
          <LeadTo to={address} />
        </>
      );
  }

  return (
    <>
      <a href={`#${CONTENT_ID}`} className={styles.skipLink}>
        {t('skipToContent')}
      </a>
      <div
        className={guestLook ? `${styles.shell} ${styles.guest}` : styles.shell}
        data-layout={guestLook ? 'guest' : undefined}
        data-no-menu-on-phone={noMenuOnPhone || undefined}
      >
        {guestLook ? (
          <div className={styles.language}>
            <LanguageSwitcher />
          </div>
        ) : (
          <MainMenu />
        )}
        <div className={styles.content}>
          <main id={CONTENT_ID} tabIndex={-1} className={styles.main}>
            <ActionMessage />
            {/* Under the heading of every page, as on the frame ProfileUnconfirmed. */}
            <UnderTheHeading value={unconfirmed ? <EmailConfirmationLine /> : null}>
              {page}
            </UnderTheHeading>
          </main>
        </div>
        {guestLook ? <GuestMenu other={!ownSignIn} /> : null}
        {/* Its texts come with the profile, so the frame does not wait for them. */}
        {me.data?.statisticsConsentQuestionPending ? (
          <Suspense fallback={null}>
            {/* It stands beside the page, so it starts anew for another user by the same key. */}
            <StatisticsQuestion key={changesOfTheUser} />
          </Suspense>
        ) : null}
        {/* Inside the frame: the messages take from it the width of the side menu. */}
        <ToastList />
      </div>
    </>
  );
}
