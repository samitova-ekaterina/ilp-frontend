import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ParsingReportResponse } from '../../../shared/models/api';
import styles from './ReportRows.module.css';
import { StateMark } from './StateMark';

// How many places each reason has: the rows open nothing, the button of the page leads to the places.
export function ReasonRows({ reasons }: Pick<ParsingReportResponse, 'reasons'>) {
  const { t } = useTranslation('library');
  return (
    <ul aria-label={t('report.reasons')} className={styles.card}>
      {reasons.map(({ reason, pendingFlagCount }) => (
        <li key={reason} className={styles.row}>
          <TriangleAlert aria-hidden className={styles.attention} />
          {/* A reason of a server newer than this page has no name here. */}
          <span className={styles.name}>{t([`reasons.${reason}`, 'reasons.other'])}</span>
          <span className={styles.count}>{pendingFlagCount}</span>
        </li>
      ))}
    </ul>
  );
}

type ExercisesRowProps = { report: ParsingReportResponse };

// Once some exercises are approved, the sign of the library stands in place of the number of all of them.
export function ExercisesRow({ report }: ExercisesRowProps) {
  const { t } = useTranslation('library');
  const { approvedExerciseCount: approved, exerciseCount } = report;
  const isReadyLeft = report.readyExerciseCount > 0 && report.pendingFlagCount === 0;
  return (
    <div className={`${styles.card} ${styles.row}`}>
      <span className={`${styles.name} ${styles.title}`}>{t('report.exercises')}</span>
      {approved > 0 ? (
        <>
          <StateMark
            kind="approved"
            label={t('list.status.approved', { count: approved })}
            count={approved}
          />
          {isReadyLeft ? <StateMark kind="parsed" label={t('report.ready')} /> : null}
        </>
      ) : (
        <span className={styles.count}>{exerciseCount}</span>
      )}
    </div>
  );
}
