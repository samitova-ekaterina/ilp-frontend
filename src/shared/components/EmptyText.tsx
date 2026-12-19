import styles from './EmptyText.module.css';

type EmptyTextProps = {
  children: string;
};

// What a page says when it has nothing to show yet, as No lessons yet.
export function EmptyText({ children }: EmptyTextProps) {
  return <p className={styles.text}>{children}</p>;
}
