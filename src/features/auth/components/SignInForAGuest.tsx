import { useTranslation } from 'react-i18next';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { useMe } from '../../../shared/services/me';
import { SIGN_IN_PATH } from '../../../shared/services/session';
import styles from './SignInForAGuest.module.css';

// One way to the sign-in on a page of a link that has none of its own: on a phone it is in the menu of a guest,
// on a computer, where the menu does not repeat it on these pages, it stands here.
export function SignInForAGuest() {
  const { t } = useTranslation('auth');
  return useMe().data === null ? (
    <div className={styles.signIn}>
      <ButtonLink to={SIGN_IN_PATH}>{t('resetPassword.signIn')}</ButtonLink>
    </div>
  ) : null;
}
