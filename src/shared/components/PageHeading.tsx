import { createContext, type ReactNode, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './PageHeading.module.css';

// What the frame of the page puts under the heading of every page, as the request to confirm the e-mail.
export const UnderTheHeading = createContext<ReactNode>(null);

type PageHeadingProps = {
  children: string;
};

export function PageHeading({ children }: PageHeadingProps) {
  const { t } = useTranslation();
  const under = useContext(UnderTheHeading);
  return (
    <>
      <title>{t('pageTitle', { page: children })}</title>
      <h1 className={styles.heading}>{children}</h1>
      {under}
    </>
  );
}
