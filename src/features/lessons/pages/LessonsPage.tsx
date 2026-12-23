import { useTranslation } from 'react-i18next';
import { EmptyText } from '../../../shared/components/EmptyText';
import { PageHeading } from '../../../shared/components/PageHeading';
import { RoleSwitch } from '../../../shared/components/RoleSwitch';

export default function LessonsPage() {
  const { t } = useTranslation('lessons');
  return (
    <>
      <PageHeading aside={<RoleSwitch role="teacher" />}>{t('common:menu.lessons')}</PageHeading>
      <EmptyText>{t('empty')}</EmptyText>
    </>
  );
}
