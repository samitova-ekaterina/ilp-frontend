import { PageHeading } from './PageHeading';

type ErrorMessageProps = {
  title: string;
  text?: string;
};

// Without a card of its own: the design puts the heading and the advice straight on the ground of the screen.
export function ErrorMessage({ title, text }: ErrorMessageProps) {
  return (
    <div role="alert">
      <PageHeading>{title}</PageHeading>
      {text ? <p>{text}</p> : null}
    </div>
  );
}
