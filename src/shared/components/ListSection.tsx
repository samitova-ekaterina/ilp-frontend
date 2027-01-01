import { ChevronDown, ChevronRight } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import utilities from '../styles/utilities.module.css';
import styles from './ListSection.module.css';

type ListSectionProps = {
  title: string;
  // May come later than the rows: the heading stands without it till then.
  count?: number;
  // The number in words for a screen reader, as "2 materials".
  countLabel?: string;
  defaultOpen?: boolean;
  foldable?: boolean;
  level?: 2 | 3;
  // For a page that draws the section anew and keeps it folded, as after a change of the width.
  onToggle?: (open: boolean) => void;
  children: ReactNode;
};

// The heading of rows of one kind, as the level A1 over its materials; a press folds them away.
export function ListSection({
  title,
  count,
  countLabel,
  defaultOpen = true,
  foldable = true,
  level = 2,
  onToggle,
  children,
}: ListSectionProps) {
  const id = useId();
  const [chosen, setChosen] = useState(defaultOpen);
  const open = chosen || !foldable;
  const name = countLabel === undefined ? title : `${title}, ${countLabel}`;
  const Heading = level === 2 ? 'h2' : 'h3';
  const Chevron = open ? ChevronDown : ChevronRight;
  const toggle = () => {
    setChosen(!open);
    onToggle?.(!open);
  };
  const words = (
    <>
      <span className={utilities.visuallyHidden}>{name}</span>
      <span aria-hidden className={styles.title}>
        {title}
      </span>
      {count === undefined ? null : (
        <span aria-hidden className={styles.count}>
          {count}
        </span>
      )}
    </>
  );
  return (
    <section aria-label={name}>
      <Heading className={styles.heading}>
        {foldable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            className={`${styles.line} ${styles.button}`}
            onClick={toggle}
          >
            <Chevron aria-hidden className={styles.chevron} />
            {words}
          </button>
        ) : (
          <span className={styles.line}>{words}</span>
        )}
      </Heading>
      <div id={id} hidden={!open} className={styles.rows}>
        {children}
      </div>
    </section>
  );
}
