import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useMatches, useNavigation } from 'react-router';
import { LoadingPlaceholder } from '../shared/components/LoadingPlaceholder';
import { ToastList } from '../shared/components/ToastList';
import styles from './AppLayout.module.css';
import { MainMenu } from './MainMenu';

const CONTENT_ID = 'content';

// A page for a person who has not signed in is marked in the list of routes and gets no menu.
export type RouteHandle = { guest?: boolean };

export function AppLayout() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const forGuest = useMatches().some((match) => (match.handle as RouteHandle | undefined)?.guest);
  return (
    <>
      <a href={`#${CONTENT_ID}`} className={styles.skipLink}>
        {t('skipToContent')}
      </a>
      <div className={styles.shell}>
        {forGuest ? null : <MainMenu />}
        <div className={styles.content}>
          <main id={CONTENT_ID} tabIndex={-1} className={styles.main}>
            {navigation.state === 'loading' ? <LoadingPlaceholder /> : null}
            <Suspense fallback={<LoadingPlaceholder />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
      <ToastList />
    </>
  );
}
