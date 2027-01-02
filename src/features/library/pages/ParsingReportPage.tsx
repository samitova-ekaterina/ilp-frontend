import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { BackLink } from '../../../shared/components/BackLink';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { ListError } from '../../../shared/components/ListError';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import type { ParsingReportResponse } from '../../../shared/models/api';
import { LIBRARY_PATH, UPLOAD_PATH } from '../../../shared/services/libraryPaths';
import { failureKey } from '../../../shared/services/request';
import { ReportNumbers } from '../components/ReportNumbers';
import { NothingLeft } from '../components/NothingLeft';
import { ExercisesRow, ReasonRows } from '../components/ReportRows';
import { flaggedPathOf } from '../paths';
import { nameInTheLibrary } from '../services/materials';
import { useParsingReport, whyNotParsed } from '../services/parsedMaterial';
import { viewOfTheReport } from '../services/reportView';
import styles from './ParsingReportPage.module.css';

function Report({ id, report }: { id: string; report: ParsingReportResponse }) {
  const { t } = useTranslation('library');
  const { instead, next } = viewOfTheReport(report);
  const pages = report.pagesWithoutText;
  return (
    <>
      <div className={styles.report}>
        {instead === 'noExercises' ? <EmptyText>{t('list.status.noExercises')}</EmptyText> : null}
        {instead === 'nothingLeft' ? <NothingLeft id={id} /> : null}
        {instead === null ? <ReportNumbers tasks={report.tasks} /> : null}
        {report.reasons.length > 0 ? <ReasonRows reasons={report.reasons} /> : null}
        {instead === 'noExercises' ? null : <ExercisesRow report={report} />}
        {pages.length > 0 ? (
          <p className={styles.pages}>
            {t('report.pagesWithoutText', { pages: pages.join(', ') })}
          </p>
        ) : null}
      </div>
      {next === null ? null : (
        <MainActions>
          <ButtonLink main to={next === 'upload' ? UPLOAD_PATH : flaggedPathOf(id)}>
            {next === 'check' ? t('report.check', { count: report.pendingFlagCount }) : null}
            {next === 'continue' ? t('report.continue') : null}
            {next === 'upload' ? t('report.uploadAnother') : null}
          </ButtonLink>
        </MainActions>
      )}
    </>
  );
}

export default function ParsingReportPage() {
  const { t } = useTranslation(['library', 'common']);
  // The route gives the page no address without it.
  const id = useParams().materialId!;
  const known = nameInTheLibrary(useQueryClient(), id);
  const { data: report, isError, error, refetch } = useParsingReport(id);
  const back = <BackLink to={LIBRARY_PATH} />;
  if (report !== undefined) {
    return (
      <>
        {back}
        <PageHeading>{report.name}</PageHeading>
        <Report id={id} report={report} />
      </>
    );
  }
  const why = whyNotParsed(error);
  if (why !== null) {
    return (
      <>
        {back}
        <ErrorMessage title={t(`report.${why}.title`)} text={t(`report.${why}.text`)} />
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeading>{known ?? t('report.title')}</PageHeading>
      {isError ? (
        <ListError reason={t(`common:${failureKey(error)}`)} onTryAgain={() => void refetch()} />
      ) : (
        <LoadingPlaceholder />
      )}
    </>
  );
}
