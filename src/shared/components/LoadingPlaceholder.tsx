import { useTranslation } from 'react-i18next';
import utilities from '../styles/utilities.module.css';
import styles from './LoadingPlaceholder.module.css';

type LoadingPlaceholderProps = {
  // In a row of a list the bar tells of the progress of that row; its name is only for a screen reader.
  shape?: 'page' | 'control' | 'row';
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
  const bar = (
    <div className={styles.track} data-bar>
      <div className={styles.runner} />
    </div>
  );
  if (shape === 'row') {
    return (
      <div role="progressbar" aria-label={label ?? t(words)} className={styles.row}>
        {bar}
      </div>
    );
  }
  return (
    <div role="status" className={styles.placeholder}>
      <span className={shape === 'control' ? utilities.visuallyHidden : styles.label}>
        {label ?? t(words)}
      </span>
      {bar}
    </div>
  );
}
