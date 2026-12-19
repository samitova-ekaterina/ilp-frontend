import { X } from 'lucide-react';
import { Button } from './Button';
import styles from './ErrorMessage.module.css';
import field from './Field.module.css';
import { PageHeading } from './PageHeading';

type ErrorMessageProps = {
  title: string;
  text?: string;
  // Why it failed, in the look of a field error, as on the frames.
  reason?: string;
  // What the user can do about it, as Try again; the message says what happened, the button what to do.
  action?: { label: string; onAction: () => void };
};

// Without a card of its own: the design puts the heading and the advice straight on the ground of the screen.
export function ErrorMessage({ title, text, reason, action }: ErrorMessageProps) {
  return (
    <div className={styles.message}>
      <div role="alert">
        <PageHeading>{title}</PageHeading>
        {text ? <p>{text}</p> : null}
        {reason ? (
          <p className={`${field.note} ${field.noteError}`}>
            <span className={field.noteIcon}>
              <X aria-hidden />
            </span>
            {reason}
          </p>
        ) : null}
      </div>
      {action ? (
        <div>
          <Button variant="secondary" onClick={action.onAction}>
            {action.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
