import { createContext, type ReactNode, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './PageHeading.module.css';

// What the frame of the page puts under the heading of every page, as the request to confirm the e-mail.
export const UnderTheHeading = createContext<ReactNode>(null);

type PageHeadingProps = {
  children: string;
  // What stands in one row with the heading at its right end, as the icons of the roles.
  aside?: ReactNode;
};

export function PageHeading({ children, aside }: PageHeadingProps) {
  const { t } = useTranslation();
  const under = useContext(UnderTheHeading);
  const heading = <h1 className={styles.heading}>{children}</h1>;
  return (
    <>
      <title>{t('pageTitle', { page: children })}</title>
      {aside === undefined ? (
        heading
      ) : (
        <div className={styles.row}>
          {heading}
          {aside}
        </div>
      )}
      {under}
    </>
  );
}
