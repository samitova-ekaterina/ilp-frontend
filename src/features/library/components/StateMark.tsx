import { Check, CheckCheck, Clock, File, type LucideIcon, TriangleAlert, X } from 'lucide-react';
import type { Mark } from '../services/materialView';
import styles from './StateMark.module.css';

type Kind = Mark | 'toCheck';

const ICONS: Record<Kind, LucideIcon> = {
  queued: Clock,
  parsed: Check,
  approved: CheckCheck,
  noExercises: File,
  notParsed: X,
  toCheck: TriangleAlert,
};

type StateMarkProps = {
  kind: Kind;
  // The sign has no words on the screen: a screen reader says these.
  label: string;
  count?: number;
};

// The round sign of a state in a row, with a number where the state has one.
export function StateMark({ kind, label, count }: StateMarkProps) {
  const Icon = ICONS[kind];
  return (
    <span
      role="img"
      aria-label={label}
      className={`${styles.mark} ${styles[kind]} ${count === undefined ? '' : styles.counted}`}
    >
      <Icon aria-hidden />
      {count}
    </span>
  );
}
