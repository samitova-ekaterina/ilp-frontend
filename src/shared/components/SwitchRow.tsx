import { useId } from 'react';
import styles from './SwitchRow.module.css';

type SwitchRowProps = {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  // A card of its own, as on the page of today; without it the row stands in a list of settings.
  card?: boolean;
};

// The whole row is the switch, so a user presses it anywhere, not only on the track.
export function SwitchRow({ label, on, onChange, card = false }: SwitchRowProps) {
  const labelId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelId}
      className={card ? `${styles.row} ${styles.card}` : styles.row}
      onClick={() => onChange(!on)}
    >
      <span id={labelId}>{label}</span>
      <span aria-hidden className={styles.track}>
        <span className={styles.knob} />
      </span>
    </button>
  );
}
