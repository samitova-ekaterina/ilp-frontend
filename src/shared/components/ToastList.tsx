import { X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { refusalText } from '../services/refusals';
import { useToasts } from '../services/toasts';
import styles from './ToastList.module.css';
import { useToastHost } from '../services/toastHost';

type Shown = ReturnType<typeof useToasts.getState>['toasts'];

function Regions({ toasts }: { toasts: Shown }) {
  const { t, i18n } = useTranslation();
  const dismiss = useToasts((state) => state.dismiss);
  return (
    <>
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
    </>
  );
}

export function ToastList() {
  const { t } = useTranslation();
  const toasts = useToasts((state) => state.toasts);
  const { host, opening } = useToastHost();
  // A message of an action of the open window stands in it; any other message waits on the page behind it.
  const ofTheWindow = opening === null ? [] : toasts.filter((toast) => toast.window === opening);
  const ofThePage = toasts.filter((toast) => !ofTheWindow.includes(toast));
  // Both regions stand on the page before any message, so a screen reader announces what appears in them.
  return (
    <>
      <section aria-label={t('toasts.label')} className={styles.list}>
        <Regions toasts={ofThePage} />
      </section>
      {host === null
        ? null
        : createPortal(
            <div className={styles.list}>
              <Regions toasts={ofTheWindow} />
            </div>,
            host,
          )}
    </>
  );
}
