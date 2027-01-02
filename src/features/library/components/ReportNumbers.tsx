import { CircleQuestionMark, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '../../../shared/components/Tooltip';
import type { ParsingReportTasks } from '../../../shared/models/api';
import styles from './ReportNumbers.module.css';

function Tile({ count, name, icon }: { count: number; name: string; icon?: ReactNode }) {
  return (
    <>
      <span className={styles.count}>
        {icon}
        {count}
      </span>{' '}
      <span>{name}</span>{' '}
    </>
  );
}

export function ReportNumbers({ tasks }: { tasks: ParsingReportTasks }) {
  const { t } = useTranslation('library');
  const { total, recognized, flagged, notParsed } = tasks;
  const notParsedTile = <Tile count={notParsed} name={t('report.notParsed')} />;
  return (
    <ul className={styles.tiles}>
      <li className={styles.tile}>
        <Tile count={total} name={t('report.total')} />
      </li>
      <li className={styles.tile}>
        <Tile count={recognized} name={t('report.recognised')} />
      </li>
      <li className={flagged > 0 ? `${styles.tile} ${styles.attention}` : styles.tile}>
        <Tile
          count={flagged}
          name={t('report.flagged')}
          icon={flagged > 0 ? <TriangleAlert aria-hidden /> : null}
        />
      </li>
      {notParsed > 0 ? (
        <li className={styles.asked}>
          <Tooltip text={t('report.notParsedHint')} describes opensWhen="pressed">
            {(describedBy, { open, toggle }) => (
              <button
                type="button"
                aria-describedby={describedBy}
                aria-expanded={open}
                className={`${styles.tile} ${styles.button}`}
                onClick={toggle}
              >
                {notParsedTile}
                <CircleQuestionMark
                  role="img"
                  aria-label={t('report.aboutNotParsed')}
                  className={styles.question}
                />
              </button>
            )}
          </Tooltip>
        </li>
      ) : (
        <li className={styles.tile}>{notParsedTile}</li>
      )}
    </ul>
  );
}
