import type { ReactNode } from 'react';
import { piecesOf } from '../../../shared/services/gaps';
import { type AnswerPart, partsOf } from '../services/taskBody';
import styles from './TaskText.module.css';

type TaskTextProps = {
  task: { number: number; text: string; body: unknown };
  // What stands in the gap of this part, in place of its row of underscores.
  children: (part: AnswerPart) => ReactNode;
};

// The sentence of a task as the document gives it, each answer in its gap.
export function TaskText({ task, children }: TaskTextProps) {
  return (
    <p className={styles.task}>
      {task.number}.{' '}
      {piecesOf(task.text, partsOf(task.body)).map((piece, index) =>
        'gap' in piece ? (
          <span key={piece.gap.id} className={styles.gap}>
            {children(piece.gap)}
          </span>
        ) : (
          // The pieces of one text never change their order.
          <span key={index}>{piece.text}</span>
        ),
      )}
    </p>
  );
}
