import { X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { refusalText } from '../services/refusals';
import { useToasts } from '../services/toasts';
import styles from './ToastList.module.css';
import { leadToTheContent } from '../services/lostFocus';
import { useToastHost } from '../services/toastHost';

type Shown = ReturnType<typeof useToasts.getState>['toasts'];

// A message may go while its button has the focus, pressed or with the end of a pause: a user of the keyboard goes on
// from the window or from the content of the page, not from the beginning.
function CloseButton({ label, onClose }: { label: string; onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const own = button.current;
    return () => {
      const content = document.querySelector('main');
      const { activeElement: now } = document;
      const window = own?.closest('dialog');
      // Pressed with the mouse in Safari, the button has no focus, and the content has it already.
      if (!window && (now === own || now === content)) {
        leadToTheContent(content);
      } else if (window && now === own) {
        window.querySelector('button')?.focus();
      }
    };
  }, []);
  return (
    <button
      ref={button}
      type="button"
      aria-label={label}
      className={styles.close}
      onClick={onClose}
    >
      <X aria-hidden className={styles.closeIcon} />
    </button>
  );
}

function Regions({ toasts }: { toasts: Shown }) {
  const { t } = useTranslation();
  const dismiss = useToasts((state) => state.dismiss);
  return (
    <>
      <div role="alert" className={styles.region}>
        {toasts.map((toast) =>
          toast.kind === 'error' ? (
            <div key={toast.id} className={`${styles.toast} ${styles.error}`}>
              <p className={styles.text}>
                {toast.text?.() ??
                  (toast.refusal ? refusalText(toast.refusal, t) : t(toast.message))}
              </p>
              <CloseButton label={t('toasts.close')} onClose={() => dismiss(toast.id)} />
            </div>
          ) : null,
        )}
      </div>
      <div role="status" className={styles.region}>
        {toasts.map((toast) =>
          toast.kind === 'done' ? (
            <p key={toast.id} className={`${styles.toast} ${styles.done}`}>
              {t(toast.says)}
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
