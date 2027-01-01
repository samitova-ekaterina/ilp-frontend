import { useTranslation } from 'react-i18next';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { RoleSwitch } from '../../../shared/components/RoleSwitch';
import {
  hasTeacher,
  mayLearnAlone,
  useLearningLinks,
} from '../../../shared/services/learningLinks';
import { UPLOAD_PATH } from '../../../shared/services/libraryPaths';
import { failureKey } from '../../../shared/services/request';

export default function DailyQueuePage() {
  const { t } = useTranslation('today');
  const links = useLearningLinks();
  // Read again beside what is on the screen: a failure then leaves the page as it is.
  if (links.data === undefined && links.isError && !links.isFetching) {
    // As a failed answer "who am I": the reason and a new attempt in place of the page; the way to the other role stays.
    return (
      <ErrorMessage
        aside={<RoleSwitch role="learner" />}
        title={t('common:errors.page.title')}
        reason={t(`common:${failureKey(links.error)}`)}
        action={{ label: t('common:errors.page.tryAgain'), onAction: () => void links.refetch() }}
      />
    );
  }
  return (
    <>
      <PageHeading aside={<RoleSwitch role="learner" />}>{t('common:menu.today')}</PageHeading>
      {links.data === undefined ? (
        <LoadingPlaceholder />
      ) : (
        <>
          <EmptyText>{t(hasTeacher(links.data) ? 'empty.withTeacher' : 'empty.none')}</EmptyText>
          {mayLearnAlone(links.data) ? (
            <MainActions>
              <ButtonLink main to={UPLOAD_PATH}>
                {t('common:uploadMaterial')}
              </ButtonLink>
            </MainActions>
          ) : null}
        </>
      )}
    </>
  );
}
