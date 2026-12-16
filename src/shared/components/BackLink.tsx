import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, type To } from 'react-router';
import styles from './TextAction.module.css';

type BackLinkProps = {
  to: To;
};

// A link and not a button: it changes the address, so the browser can open it in a new tab.
export function BackLink({ to }: BackLinkProps) {
  const { t } = useTranslation();
  return (
    <Link to={to} className={styles.action}>
      <ChevronLeft aria-hidden className={styles.icon} />
      {t('back')}
    </Link>
  );
}
