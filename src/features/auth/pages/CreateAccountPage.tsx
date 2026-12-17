import { useTranslation } from 'react-i18next';
import { PageHeading } from '../../../shared/components/PageHeading';

export default function CreateAccountPage() {
  const { t } = useTranslation('auth');
  return <PageHeading>{t('createAccount.title')}</PageHeading>;
}
