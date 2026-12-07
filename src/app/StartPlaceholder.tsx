import { useEffect, useState } from 'react';
import { LoadingPlaceholder } from '../shared/components/LoadingPlaceholder';
import styles from './AppLayout.module.css';

// A person stops waiting attentively after about ten seconds, so from then on the words say what is going on.
export const WORDS_CHANGE_AFTER = 10_000;

export function StartPlaceholder() {
  const [long, setLong] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setLong(true), WORDS_CHANGE_AFTER);
    return () => clearTimeout(timer);
  }, []);

  return <LoadingPlaceholder words={long ? 'starting' : 'loading'} />;
}

// Shown before the frame of the page exists, so it brings the indents of the content with it.
export function StartPage() {
  return (
    <div className={styles.main}>
      <StartPlaceholder />
    </div>
  );
}
