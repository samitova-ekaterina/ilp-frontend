import { CircleQuestionMark } from 'lucide-react';
import styles from './IconButton.module.css';
import { Tooltip } from './Tooltip';

type HintButtonProps = {
  // What the hint is about: the name of the button for a screen reader.
  label: string;
  text: string;
};

// The ? in a square: a press opens its hint in a cloud, and another one closes it.
export function HintButton({ label, text }: HintButtonProps) {
  return (
    <Tooltip text={text} describes opensWhen="pressed">
      {(describedBy, { open, toggle }) => (
        <button
          type="button"
          aria-label={label}
          aria-describedby={describedBy}
          aria-expanded={open}
          className={styles.button}
          onClick={toggle}
        >
          <CircleQuestionMark aria-hidden className={styles.icon} />
        </button>
      )}
    </Tooltip>
  );
}
