import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TextButton } from '../shared/components/TextButton';
import { useLetterAgain } from '../shared/services/emailConfirmation';
import styles from './EmailConfirmationLine.module.css';

// Under the heading of every page of a user whose address is not confirmed, until it is, as on the frame ProfileUnconfirmed.
export function EmailConfirmationLine() {
  const { t } = useTranslation();
  // The line stands on every page: a letter asked for on one page is still on its way on the next one.
  const letter = useLetterAgain();
  return (
    <div className={styles.line}>
      <p className={styles.request}>
        <TriangleAlert aria-hidden className={styles.icon} />
        {t('emailLine.text')}
      </p>
      <TextButton disabled={letter.onItsWay} onClick={letter.ask}>
        {t('emailLine.send')}
      </TextButton>
    </div>
  );
}
