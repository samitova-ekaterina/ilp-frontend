import { LogIn, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import { ButtonLink } from '../shared/components/ButtonLink';
import { CREATE_ACCOUNT_PATH, RETURN_PARAMETER, SIGN_IN_PATH } from './access';
import styles from './GuestMenu.module.css';

const ITEMS = [
  { path: SIGN_IN_PATH, title: 'guestMenu.signIn', icon: LogIn },
  { path: CREATE_ACCOUNT_PATH, title: 'guestMenu.createAccount', icon: UserPlus },
] as const;

// The address to return to after the sign-in goes with the guest from one page of a guest to the other.
function keptReturn(search: string): string {
  const address = new URLSearchParams(search).get(RETURN_PARAMETER);
  return address === null ? '' : `?${new URLSearchParams({ [RETURN_PARAMETER]: address })}`;
}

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
  const other = pathname === SIGN_IN_PATH ? ITEMS[1] : ITEMS[0];
  return (
    <nav aria-label={t('guestMenu.label')} className={styles.menu}>
      <ul className={styles.list}>
        {ITEMS.map((item) => (
          <li key={item.path}>
            <NavLink to={{ pathname: item.path, search: kept }} className={styles.item}>
              <item.icon aria-hidden className={styles.icon} />
              {t(item.title)}
            </NavLink>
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
