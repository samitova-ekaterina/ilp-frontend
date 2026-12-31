import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import styles from './QuestionDialog.module.css';
import { goesOnWith, lastPress } from '../services/lastPress';
import { takeTheLostFocus } from '../services/lostFocus';
import { closeTheWindow, openTheWindow } from '../services/toastHost';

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

// Another question may still be open: behind it nothing can take the focus.
function whatIsUnderTheWindow(): HTMLElement | null {
  const windows = [...document.querySelectorAll('dialog[open]')];
  return windows.at(-1)?.querySelector('button') ?? document.querySelector('h1');
}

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
  const openedBy = useRef<ReturnType<typeof lastPress>>(null);

  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) {
      openedBy.current = lastPress();
      element?.showModal();
      // React puts no autofocus attribute into the page, so the window does not find Cancel by itself.
      cancel.current?.focus();
    } else if (!open && element?.open) {
      element.close();
      // The button that opened the window may have gone with what the window asked about.
      takeTheLostFocus(whatIsUnderTheWindow());
    }
    if (open && element) {
      const opening = openTheWindow(element);
      return () => closeTheWindow(opening);
    }
  }, [open]);

  // Answered here or in another tab, the question may go from the page as a whole, without closing first.
  useEffect(() => () => takeTheLostFocus(whatIsUnderTheWindow()), []);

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
      <div
        className={styles.buttons}
        onClickCapture={(event) => {
          // On a low screen the window opens over the button pressed: quick presses in a row must not answer it unread.
          if (goesOnWith(openedBy.current, event.nativeEvent)) {
            openedBy.current = lastPress();
            event.stopPropagation();
          }
        }}
      >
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
