import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paragraphsOf, useCurrentPolicy } from '../services/policy';
import { Button } from './Button';
import { LoadingPlaceholder } from './LoadingPlaceholder';
import styles from './TermsBox.module.css';

type TermsBoxProps = {
  // Called once for a version, when the end of its text has been in sight: then the checkboxes under the box open.
  onReadToEnd: (version: string) => void;
};

export function TermsBox({ onReadToEnd }: TermsBoxProps) {
  const { t } = useTranslation('auth');
  const policy = useCurrentPolicy();
  // A text that has come stays when a later request for it fails.
  if (policy.data) {
    return (
      <TermsText
        key={policy.data.versionNumber}
        version={policy.data.versionNumber}
        text={policy.data.policyText}
        onReadToEnd={onReadToEnd}
      />
    );
  }
  if (policy.isError) {
    return (
      <div className={`${styles.frame} ${styles.failed}`}>
        <p>{t('createAccount.termsFailed')}</p>
        <Button variant="secondary" onClick={() => void policy.refetch()}>
          {t('common:errors.page.tryAgain')}
        </Button>
      </div>
    );
  }
  return (
    <div className={styles.frame}>
      <LoadingPlaceholder shape="control" />
    </div>
  );
}

type TermsTextProps = TermsBoxProps & { version: string; text: string };

function TermsText({ version, text, onReadToEnd }: TermsTextProps) {
  const { t } = useTranslation('auth');
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [atTheEnd, setAtTheEnd] = useState(false);
  const told = useRef(false);
  const tell = useEffectEvent(() => onReadToEnd(version));

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        setAtTheEnd(entry.isIntersecting);
        if (entry.isIntersecting && !told.current) {
          told.current = true;
          tell();
        }
      },
      { root: box.current },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={atTheEnd ? styles.frame : `${styles.frame} ${styles.continues}`}>
      <div ref={box} role="region" aria-labelledby={titleId} tabIndex={0} className={styles.scroll}>
        <h2 id={titleId} className={styles.title}>
          {t('createAccount.terms')}
        </h2>
        <p className={styles.version}>{t('createAccount.version', { number: version })}</p>
        {paragraphsOf(text).map((paragraph, index) => (
          <p key={index} className={styles.paragraph}>
            {paragraph}
          </p>
        ))}
        <div ref={end} className={styles.end} />
      </div>
    </div>
  );
}
