import { type ReactNode, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation, useMatches, useNavigation } from 'react-router';
import { ErrorMessage } from '../shared/components/ErrorMessage';
import { LoadingPlaceholder } from '../shared/components/LoadingPlaceholder';
import { ToastList } from '../shared/components/ToastList';
import { chooseLanguage } from '../shared/i18n/i18n';
import { useMe } from '../shared/services/me';
import { redirectFor } from './access';
import styles from './AppLayout.module.css';
import { MainMenu } from './MainMenu';
import { StartPlaceholder } from './StartPlaceholder';

const CONTENT_ID = 'content';

// A page for a person who has not signed in is marked in the list of routes and gets no menu.
export type RouteHandle = { guest?: boolean };

export function AppLayout() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { pathname, search } = useLocation();
  const forGuest = useMatches().some((match) => (match.handle as RouteHandle | undefined)?.guest);
  const me = useMe();
  const language = me.data?.interfaceLanguage;

  useEffect(() => {
    if (language !== undefined) {
      void chooseLanguage(language);
    }
  }, [language]);

  let page: ReactNode;
  if (me.isPending) {
    page = <StartPlaceholder />;
  } else if (me.isError) {
    page = <ErrorMessage title={t('errors.page.title')} text={t('errors.page.text')} />;
  } else {
    const address = redirectFor(me.data, { pathname, search, forGuest });
    page =
      address === null ? (
        <>
          {navigation.state === 'loading' ? <LoadingPlaceholder /> : null}
          <Suspense fallback={<LoadingPlaceholder />}>
            <Outlet />
          </Suspense>
        </>
      ) : (
        <Navigate to={address} replace />
      );
  }

  return (
    <>
      <a href={`#${CONTENT_ID}`} className={styles.skipLink}>
        {t('skipToContent')}
      </a>
      <div className={styles.shell}>
        {forGuest ? null : <MainMenu />}
        <div className={styles.content}>
          <main id={CONTENT_ID} tabIndex={-1} className={styles.main}>
            {page}
          </main>
        </div>
      </div>
      <ToastList />
    </>
  );
}
