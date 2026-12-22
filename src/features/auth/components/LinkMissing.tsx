import { useTranslation } from 'react-i18next';
import { SignInForAGuest } from './SignInForAGuest';
import styles from './LinkMissing.module.css';

// The page of a link without its value.
export function LinkMissing() {
  const { t } = useTranslation('auth');
  return (
    <>
      <p className={styles.text}>{t('link.missing')}</p>
      <SignInForAGuest />
    </>
  );
}
