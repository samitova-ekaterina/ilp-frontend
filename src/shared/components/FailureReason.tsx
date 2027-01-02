import { X } from 'lucide-react';
import field from './Field.module.css';

type FailureReasonProps = {
  children: string;
};

// Why something has failed, in the look of a field error, as on the frames.
export function FailureReason({ children }: FailureReasonProps) {
  return (
    <p className={`${field.note} ${field.noteError}`}>
      <span className={field.noteIcon}>
        <X aria-hidden />
      </span>
      {children}
    </p>
  );
}
