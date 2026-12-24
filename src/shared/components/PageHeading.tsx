import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { takeTheLostFocus } from '../services/lostFocus';
import styles from './PageHeading.module.css';

// What the frame of the page puts under the heading of every page, as the request to confirm the e-mail.
export const UnderTheHeading = createContext<ReactNode>(null);

type PageHeadingProps = {
  children: string;
  // What stands in one row with the heading at its right end, as the icons of the roles.
  aside?: ReactNode;
  // A short text at the right end of the line of the heading, as "1/2" of a screen of two.
  note?: string;
};

export function PageHeading({ children, aside, note }: PageHeadingProps) {
  const { t } = useTranslation();
  const under = useContext(UnderTheHeading);
  const own = useRef<HTMLHeadingElement>(null);
  // After each drawing: a new page, the next screen of a form, a list without the row that was pressed.
  useEffect(() => takeTheLostFocus(own.current));
  const heading = (
    <h1 ref={own} tabIndex={-1} className={styles.heading}>
      {children}
    </h1>
  );
  return (
    <>
      <title>{t('pageTitle', { page: children })}</title>
      {aside !== undefined ? (
        <div className={styles.row}>
          {heading}
          {aside}
        </div>
      ) : note !== undefined ? (
        <div className={styles.noteRow}>
          {heading}
          <span className={styles.note}>{note}</span>
        </div>
      ) : (
        heading
      )}
      {under}
    </>
  );
}
