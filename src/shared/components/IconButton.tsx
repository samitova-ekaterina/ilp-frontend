import type { LucideIcon } from 'lucide-react';
import styles from './IconButton.module.css';
import { Tooltip } from './Tooltip';

type IconButtonProps = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  // Only for a button whose name stays the same when it is on or off: then a screen reader says the state.
  pressed?: boolean;
  disabled?: boolean;
};

export function IconButton({
  label,
  icon: Icon,
  onClick,
  pressed,
  disabled = false,
}: IconButtonProps) {
  return (
    <Tooltip text={label}>
      {() => (
        // A button that cannot be pressed keeps its focus and its cloud, so the user can learn its name.
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          aria-disabled={disabled || undefined}
          className={styles.button}
          onClick={disabled ? undefined : onClick}
        >
          <Icon aria-hidden className={styles.icon} />
        </button>
      )}
    </Tooltip>
  );
}
