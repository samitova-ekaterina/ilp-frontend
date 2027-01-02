import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { Tooltip } from '../../../shared/components/Tooltip';
import utilities from '../../../shared/styles/utilities.module.css';
import { flaggedPathOf, reportPathOf } from '../paths';
import type { Mark, MaterialView } from '../services/materialView';
import styles from './MaterialRow.module.css';
import { StateMark } from './StateMark';

// What a user may ask about: how long to wait and why it has failed.
const EXPLAINED: ReadonlySet<Mark | null> = new Set<Mark>(['queued', 'notParsed']);

type MaterialRowProps = {
  id: string;
  name: string;
  level: string | null;
  view: MaterialView;
  // On a computer the row names the level and the reason itself; on a phone the heading and the cloud do.
  wide: boolean;
};

export function MaterialRow({ id, name, level, view, wide }: MaterialRowProps) {
  const { t } = useTranslation('library');
  const { mark, parsing, approved, placesToCheck, hasReport } = view;
  const reason = view.reason === null ? undefined : t(`list.reason.${view.reason}`);
  const words = mark === null ? '' : t(`list.status.${mark}`, { reason, count: approved });
  const places = t('list.places', { count: placesToCheck });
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
      {mark === null ? null : (
        <span className={styles.state}>
          <StateMark kind={mark} label={words} count={approved || undefined} />
        </span>
      )}
    </span>
  );
  const material = hasReport ? (
    <Link to={reportPathOf(id)} className={`${styles.material} ${styles.link}`}>
      {parts}
    </Link>
  ) : (
    <div className={styles.material}>{parts}</div>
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
        material
      )}
      {placesToCheck > 0 ? (
        // The links of a page may be listed without their rows: each says which material it is about.
        <Link
          to={flaggedPathOf(id)}
          aria-label={`${name}, ${places}`}
          className={`${styles.places} ${styles.link}`}
        >
          <StateMark kind="toCheck" label={places} count={placesToCheck} />
          <ChevronRight aria-hidden className={styles.chevron} />
        </Link>
      ) : null}
    </li>
  );
}
