import { useTranslation } from 'react-i18next';
import styles from './PageHeading.module.css';

type PageHeadingProps = {
  children: string;
};

export function PageHeading({ children }: PageHeadingProps) {
  const { t } = useTranslation();
  return (
    <>
      <title>{t('pageTitle', { page: children })}</title>
      <h1 className={styles.heading}>{children}</h1>
    </>
  );
}
