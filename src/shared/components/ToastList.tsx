import { CircleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToasts } from '../services/toasts';
import styles from './ToastList.module.css';

export function ToastList() {
  const { t } = useTranslation();
  const toasts = useToasts((state) => state.toasts);
  const dismiss = useToasts((state) => state.dismiss);
  return (
    <section aria-label={t('toasts.label')} className={styles.list}>
      {toasts.map((toast) => (
        <div key={toast.id} role="alert" className={styles.toast}>
          <CircleAlert aria-hidden className={styles.icon} />
          <p className={styles.message}>{t(toast.message)}</p>
          <button
            type="button"
            aria-label={t('toasts.close')}
            className={styles.close}
            onClick={() => dismiss(toast.id)}
          >
            <X aria-hidden className={styles.closeIcon} />
          </button>
        </div>
      ))}
    </section>
  );
}
