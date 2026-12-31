import { useTranslation } from 'react-i18next';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { RoleSwitch } from '../../../shared/components/RoleSwitch';
import { UPLOAD_PATH } from '../../../shared/services/libraryPaths';

export default function LessonsPage() {
  const { t } = useTranslation('lessons');
  return (
    <>
      <PageHeading aside={<RoleSwitch role="teacher" />}>{t('common:menu.lessons')}</PageHeading>
      <EmptyText>{t('empty')}</EmptyText>
      <MainActions>
        {/* Not the main one: that place is of the invitation of a student. */}
        <ButtonLink to={UPLOAD_PATH}>{t('common:uploadMaterial')}</ButtonLink>
      </MainActions>
    </>
  );
}
