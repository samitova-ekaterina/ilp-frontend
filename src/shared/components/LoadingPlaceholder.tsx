import { useTranslation } from 'react-i18next';
import utilities from '../styles/utilities.module.css';
import styles from './LoadingPlaceholder.module.css';

type LoadingPlaceholderProps = {
  shape?: 'page' | 'control';
  words?: 'loading' | 'starting';
  // A ready text of the page instead of the common words, as Checking the link.
  label?: string;
};

export function LoadingPlaceholder({
  shape = 'page',
  words = 'loading',
  label,
}: LoadingPlaceholderProps) {
  const { t } = useTranslation();
  return (
    <div role="status" className={styles.placeholder}>
      <span className={shape === 'control' ? utilities.visuallyHidden : styles.label}>
        {label ?? t(words)}
      </span>
      <div className={styles.track}>
        <div className={styles.runner} />
      </div>
    </div>
  );
}
