import { Check, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import utilities from '../styles/utilities.module.css';
import styles from './Settings.module.css';

type SettingsListProps = {
  // A name for a screen reader, when the cards of a page differ in what they hold.
  label?: string;
  children: ReactNode;
};

// A card of rows: a link, a line of information, a switch row or an action, with a line between the rows.
export function SettingsList({ label, children }: SettingsListProps) {
  return (
    <section aria-label={label} className={styles.list}>
      {children}
    </section>
  );
}

type SettingsLinkProps = {
  to: To;
  label: string;
  value?: string;
};

export function SettingsLink({ to, label, value }: SettingsLinkProps) {
  return (
    <Link to={to} className={styles.row}>
      {/* The space keeps the name and the value two words for a screen reader. */}
      <span>{label}</span>{' '}
      <span className={`${styles.value} ${styles.long}`}>
        {value}
        <ChevronRight aria-hidden className={styles.chevron} />
      </span>
    </Link>
  );
}

type SettingsInfoProps = {
  label: string;
  value: string;
  // A tick in place of the word, as at a role the user has; the word stays for a screen reader.
  checkMark?: boolean;
};

export function SettingsInfo({ label, value, checkMark = false }: SettingsInfoProps) {
  return (
    <div className={styles.row}>
      <span>{label}</span>{' '}
      {checkMark ? (
        <span className={styles.value}>
          <span className={utilities.visuallyHidden}>{value}</span>
          <Check aria-hidden className={styles.check} />
        </span>
      ) : (
        <span className={`${styles.value} ${styles.long}`}>{value}</span>
      )}
    </div>
  );
}

type SettingsActionProps = {
  onClick: () => void;
  children: ReactNode;
};

export function SettingsAction({ onClick, children }: SettingsActionProps) {
  return (
    <button type="button" className={`${styles.row} ${styles.action}`} onClick={onClick}>
      {children}
    </button>
  );
}
