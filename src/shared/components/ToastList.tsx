import { X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { refusalText } from '../services/refusals';
import { useToasts } from '../services/toasts';
import styles from './ToastList.module.css';
import { useToastHost } from './toastHost';

export function ToastList() {
  const { t, i18n } = useTranslation();
  const toasts = useToasts((state) => state.toasts);
  const dismiss = useToasts((state) => state.dismiss);
  const host = useToastHost((state) => state.host);
  // Both regions stand on the page before any message, so a screen reader announces what appears in them.
  const list = (
    <section aria-label={t('toasts.label')} className={styles.list}>
      <div role="alert" className={styles.region}>
        {toasts.map((toast) =>
          toast.kind === 'error' ? (
            <div key={toast.id} className={`${styles.toast} ${styles.error}`}>
              <p className={styles.text}>
                {toast.refusal ? refusalText(toast.refusal, t, i18n.language) : t(toast.message)}
              </p>
              <button
                type="button"
                aria-label={t('toasts.close')}
                className={styles.close}
                onClick={() => dismiss(toast.id)}
              >
                <X aria-hidden className={styles.closeIcon} />
              </button>
            </div>
          ) : null,
        )}
      </div>
      <div role="status" className={styles.region}>
        {toasts.map((toast) =>
          toast.kind === 'done' ? (
            <p key={toast.id} className={`${styles.toast} ${styles.done}`}>
              {toast.text}
            </p>
          ) : null,
        )}
      </div>
    </section>
  );
  return host === null ? list : createPortal(list, host);
}
