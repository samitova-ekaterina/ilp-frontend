import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../../../shared/components/LanguageSwitcher';
import { PageHeading } from '../../../shared/components/PageHeading';

export default function ProfilePage() {
  const { t } = useTranslation('profile');
  return (
    <>
      <PageHeading>{t('title')}</PageHeading>
      <LanguageSwitcher />
    </>
  );
}
