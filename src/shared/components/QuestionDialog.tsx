import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import styles from './QuestionDialog.module.css';
import { useToastHost } from './toastHost';

type QuestionDialogProps = {
  open: boolean;
  question: string;
  // What the action is about, as the name of a material or of a student; a question about the user has none.
  subject?: string;
  consequence?: string;
  // Content under the subject, as a link to the terms.
  children?: ReactNode;
  action: string;
  variant?: 'main' | 'danger';
  // While the server answers, the action cannot be pressed again; the page puts its word of sending into action.
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function QuestionDialog({
  open,
  question,
  subject,
  consequence,
  children,
  action,
  variant = 'main',
  busy = false,
  onConfirm,
  onCancel,
}: QuestionDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) {
      element?.showModal();
      // React puts no autofocus attribute into the page, so the window does not find Cancel by itself.
      cancel.current?.focus();
    } else if (!open && element?.open) {
      element.close();
    }
    if (open && element) {
      useToastHost.setState({ host: element });
      return () => {
        if (useToastHost.getState().host === element) {
          useToastHost.setState({ host: null });
        }
      };
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={styles.dialog}
      onCancel={(event) => {
        // The page decides when the window closes, so Esc only asks it to.
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id={titleId} className={styles.question}>
        {question}
      </h2>
      {subject && <p className={styles.subject}>{subject}</p>}
      {consequence && <p className={styles.consequence}>{consequence}</p>}
      {children && <div className={styles.content}>{children}</div>}
      <div className={styles.buttons}>
        <Button ref={cancel} variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button variant={variant} disabled={busy} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </dialog>
  );
}
