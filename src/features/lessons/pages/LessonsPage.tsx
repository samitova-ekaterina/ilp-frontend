import { useTranslation } from 'react-i18next';
import { PageHeading } from '../../../shared/components/PageHeading';

export default function LessonsPage() {
  const { t } = useTranslation();
  return <PageHeading>{t('menu.lessons')}</PageHeading>;
}
