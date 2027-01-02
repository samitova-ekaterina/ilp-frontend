import { Check, Clock, File, type LucideIcon, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { Tooltip } from '../../../shared/components/Tooltip';
import utilities from '../../../shared/styles/utilities.module.css';
import type { Mark, MaterialView } from '../services/materialView';
import styles from './MaterialRow.module.css';

const ICONS: Record<Mark, LucideIcon> = {
  queued: Clock,
  parsed: Check,
  noExercises: File,
  notParsed: X,
};

// What a user may ask about: how long to wait and why it has failed.
const EXPLAINED: ReadonlySet<Mark | null> = new Set<Mark>(['queued', 'notParsed']);

type MaterialRowProps = {
  name: string;
  level: string | null;
  view: MaterialView;
  // On a computer the row names the level and the reason itself; on a phone the heading and the cloud do.
  wide: boolean;
};

export function MaterialRow({ name, level, view, wide }: MaterialRowProps) {
  const { t } = useTranslation('library');
  const { mark, parsing, placesToCheck } = view;
  const reason = view.reason === null ? undefined : t(`list.reason.${view.reason}`);
  const words = mark === null ? '' : t(`list.status.${mark}`, { reason });
  const Icon = mark === null ? null : ICONS[mark];
  const shownLevel = wide ? level : null;
  const isExplained = EXPLAINED.has(mark);
  const parts = (
    <span aria-hidden={isExplained || undefined} className={styles.parts}>
      <span className={styles.name}>
        {name}
        {wide && reason !== undefined ? <span className={styles.reason}>{reason}</span> : null}
      </span>
      {shownLevel === null ? null : <span className={styles.level}>{shownLevel}</span>}
      {parsing ? (
        <span className={styles.bar}>
          <LoadingPlaceholder shape="row" label={t('list.status.parsing')} />
        </span>
      ) : null}
      {mark !== null && Icon !== null ? (
        <span role="img" aria-label={words} className={`${styles.mark} ${styles[mark]}`}>
          <Icon aria-hidden />
        </span>
      ) : null}
    </span>
  );
  return (
    <li className={styles.row}>
      {isExplained ? (
        <Tooltip text={words} opensWhen="pressed">
          {(_, { open, toggle }) => (
            <button
              type="button"
              aria-expanded={open}
              className={`${styles.material} ${styles.button}`}
              onClick={toggle}
            >
              <span className={utilities.visuallyHidden}>
                {[name, shownLevel, words].filter((part) => part !== null).join(', ')}
              </span>
              {parts}
            </button>
          )}
        </Tooltip>
      ) : (
        <div className={styles.material}>{parts}</div>
      )}
      {placesToCheck > 0 ? (
        <div className={styles.places}>
          <span
            role="img"
            aria-label={t('list.places', { count: placesToCheck })}
            className={`${styles.mark} ${styles.toCheck}`}
          >
            <TriangleAlert aria-hidden />
            {placesToCheck}
          </span>
        </div>
      ) : null}
    </li>
  );
}
