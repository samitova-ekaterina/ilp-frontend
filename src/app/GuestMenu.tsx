import { LogIn, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { ButtonLink } from '../shared/components/ButtonLink';
import { keptReturn } from '../shared/services/returnAddress';
import { CREATE_ACCOUNT_PATH, SIGN_IN_PATH } from './access';
import styles from './GuestMenu.module.css';
import { isThePage } from '../shared/services/thePage';

const ITEMS = [
  { path: SIGN_IN_PATH, title: 'guestMenu.signIn', icon: LogIn },
  { path: CREATE_ACCOUNT_PATH, title: 'guestMenu.createAccount', icon: UserPlus },
] as const;

// On a phone the two pages of a guest at the bottom; on a computer one button to another page, under the form.
type GuestMenuProps = {
  // A page for everyone offers the sign-in itself where it is needed: a second button would repeat it.
  other?: boolean;
};

export function GuestMenu({ other: withOther = true }: GuestMenuProps) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const kept = keptReturn(search);
  // From the sign-in page to a new account; from any other page of a guest back to the sign-in.
  const other = isThePage(pathname, SIGN_IN_PATH) ? ITEMS[1] : ITEMS[0];
  return (
    <nav aria-label={t('guestMenu.label')} className={styles.menu}>
      <ul className={styles.list}>
        {ITEMS.map((item) => (
          <li key={item.path}>
            <Link
              to={{ pathname: item.path, search: kept }}
              aria-current={isThePage(pathname, item.path) ? 'page' : undefined}
              className={styles.item}
            >
              <item.icon aria-hidden className={styles.icon} />
              {t(item.title)}
            </Link>
          </li>
        ))}
      </ul>
      {withOther ? (
        <div className={styles.other}>
          <ButtonLink to={{ pathname: other.path, search: kept }}>{t(other.title)}</ButtonLink>
        </div>
      ) : null}
    </nav>
  );
}
