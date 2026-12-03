import styles from './ErrorMessage.module.css';
import { PageHeading } from './PageHeading';

type ErrorMessageProps = {
  title: string;
  text?: string;
};

export function ErrorMessage({ title, text }: ErrorMessageProps) {
  return (
    <div role="alert" className={styles.message}>
      <PageHeading>{title}</PageHeading>
      {text ? <p>{text}</p> : null}
    </div>
  );
}
