import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TextButton } from '../shared/components/TextButton';
import { useSendConfirmationLetter } from '../shared/services/emailConfirmation';
import styles from './EmailConfirmationLine.module.css';

// Under the heading of every page of a user whose address is not confirmed, until it is, as on the frame ProfileUnconfirmed.
export function EmailConfirmationLine() {
  const { t } = useTranslation();
  const send = useSendConfirmationLetter();
  return (
    <div className={styles.line}>
      <p className={styles.request}>
        <TriangleAlert aria-hidden className={styles.icon} />
        {t('emailLine.text')}
      </p>
      <TextButton disabled={send.isPending} onClick={() => send.mutate()}>
        {t('emailLine.send')}
      </TextButton>
    </div>
  );
}
