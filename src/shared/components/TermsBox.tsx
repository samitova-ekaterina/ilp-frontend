import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paragraphsOf, useCurrentPolicy } from '../services/policy';
import { Button } from './Button';
import { LoadingPlaceholder } from './LoadingPlaceholder';
import styles from './TermsBox.module.css';

type TermsBoxProps = {
  // Called once for a version, when the end of its text has been in sight: then the checkboxes under the box open.
  // Where nothing waits for the reading, as in the window about the rights, there is none.
  onReadToEnd?: (version: string) => void;
};

export function TermsBox({ onReadToEnd }: TermsBoxProps) {
  const { t } = useTranslation();
  const policy = useCurrentPolicy();
  const place = useRef<HTMLDivElement>(null);
  const hasCome = policy.data !== undefined;
  // The text takes the focus over from its place: only then the arrows scroll it.
  useEffect(() => {
    if (hasCome && document.activeElement === place.current) {
      place.current?.querySelector<HTMLElement>('[role="region"]')?.focus();
    }
  }, [hasCome]);

  // The place stays whatever stands in it: it keeps the focus when the pressed "Try again" goes.
  return (
    <div ref={place} tabIndex={-1} className={styles.place}>
      {/* A text that has come stays when a later request for it fails. */}
      {policy.data ? (
        <TermsText
          key={policy.data.versionNumber}
          version={policy.data.versionNumber}
          text={policy.data.policyText}
          onReadToEnd={onReadToEnd}
        />
      ) : policy.isError ? (
        <div className={`${styles.frame} ${styles.failed}`}>
          <p>{t('terms.failed')}</p>
          <Button
            variant="secondary"
            onClick={() => {
              place.current?.focus();
              void policy.refetch();
            }}
          >
            {t('errors.page.tryAgain')}
          </Button>
        </div>
      ) : (
        <div className={styles.frame}>
          <LoadingPlaceholder shape="control" />
        </div>
      )}
    </div>
  );
}

type TermsTextProps = TermsBoxProps & {
  version: string;
  text: string;
};

function TermsText({ version, text, onReadToEnd }: TermsTextProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [atTheEnd, setAtTheEnd] = useState(false);
  const told = useRef(false);
  const tell = useEffectEvent(() => onReadToEnd?.(version));

  useEffect(() => {
    const observer = new IntersectionObserver(
      // Firefox may tell of two changes at once, in their order.
      (changes) => {
        setAtTheEnd(changes.at(-1)!.isIntersecting);
        if (changes.some(({ isIntersecting }) => isIntersecting) && !told.current) {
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
          {t('terms.title')}
        </h2>
        <p className={styles.version}>{t('terms.version', { number: version })}</p>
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
