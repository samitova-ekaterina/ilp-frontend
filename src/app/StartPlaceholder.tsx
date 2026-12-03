import { LoadingPlaceholder } from '../shared/components/LoadingPlaceholder';
import styles from './AppLayout.module.css';

export function StartPlaceholder() {
  return (
    <div className={styles.main}>
      <LoadingPlaceholder />
    </div>
  );
}
