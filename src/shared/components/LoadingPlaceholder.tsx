import { useTranslation } from 'react-i18next';
import utilities from '../styles/utilities.module.css';
import styles from './LoadingPlaceholder.module.css';

type LoadingPlaceholderProps = {
  shape?: 'page' | 'control';
};

export function LoadingPlaceholder({ shape = 'page' }: LoadingPlaceholderProps) {
  const { t } = useTranslation();
  return (
    <div role="status" className={styles.placeholder}>
      <span className={shape === 'control' ? utilities.visuallyHidden : styles.label}>
        {t('loading')}
      </span>
      <div className={styles.track}>
        <div className={styles.runner} />
      </div>
    </div>
  );
}
