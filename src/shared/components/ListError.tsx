import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import styles from './ErrorMessage.module.css';
import { FailureReason } from './FailureReason';

type ListErrorProps = {
  reason: string;
  onTryAgain: () => void;
};

// In the place of a list that has not come: the heading and the main button of the page stay.
export function ListError({ reason, onTryAgain }: ListErrorProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.message}>
      <div role="alert">
        <FailureReason>{reason}</FailureReason>
      </div>
      <div>
        <Button variant="secondary" onClick={onTryAgain}>
          {t('errors.page.tryAgain')}
        </Button>
      </div>
    </div>
  );
}
