import { useTranslation } from 'react-i18next';
import { BackLink } from '../../../shared/components/BackLink';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { PageHeading } from '../../../shared/components/PageHeading';
import { currentRoleOf, useCurrentRole } from '../../../shared/services/currentRole';
import { LIBRARY_PATH } from '../../../shared/services/libraryPaths';
import { useMe } from '../../../shared/services/me';
import { failureKey } from '../../../shared/services/request';
import { UploadForm } from '../components/UploadForm';
import { useCefrLevels } from '../services/cefrLevels';
import { useStudyLanguages } from '../services/studyLanguages';
import { useUploadLimits } from '../services/uploadLimits';
import styles from './MaterialUploadPage.module.css';

function BackToTheLibrary() {
  return (
    <div className={styles.back}>
      <BackLink to={LIBRARY_PATH} />
    </div>
  );
}

// The form opens only with both lists: what is seen in its fields is what will be sent.
export default function MaterialUploadPage() {
  const { t } = useTranslation(['library', 'common']);
  const me = useMe();
  const remembered = useCurrentRole((state) => state.role);
  const role = me.data ? currentRoleOf(me.data, remembered) : null;
  const levels = useCefrLevels();
  const studyLanguages = useStudyLanguages();
  // Asked for together with the lists, but not waited for.
  const limits = useUploadLimits();
  // An empty list is of no use either: a field nothing can be chosen in closes the form for good.
  const failed = [levels, studyLanguages].filter(({ isError, data }) =>
    data ? data.length === 0 : isError,
  );
  if (failed.length > 0) {
    return (
      <>
        <BackToTheLibrary />
        <ErrorMessage
          title={t('common:errors.page.title')}
          reason={t(`common:${failureKey(failed[0].error)}`)}
          action={{
            label: t('common:errors.page.tryAgain'),
            onAction: () => failed.forEach((list) => void list.refetch()),
          }}
        />
      </>
    );
  }
  return (
    <>
      <BackToTheLibrary />
      <PageHeading>{t('upload.title')}</PageHeading>
      {levels.data && studyLanguages.data ? (
        <UploadForm
          levels={levels.data}
          studyLanguages={studyLanguages.data}
          limits={limits.data}
          role={role}
        />
      ) : (
        <LoadingPlaceholder />
      )}
    </>
  );
}
