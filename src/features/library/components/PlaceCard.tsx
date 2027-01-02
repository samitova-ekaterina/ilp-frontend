import { TriangleAlert } from 'lucide-react';
import { type Ref, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { FlaggedPlace } from '../../../shared/models/api';
import { nameOfTheExercise } from '../services/exerciseName';
import { stateOf } from '../services/placeChoice';
import { NoTypeContent } from './NoTypeContent';
import styles from './PlaceCard.module.css';
import { TaskText } from './TaskText';

// A gap without an answer looks as in the document.
const GAP = '___';

type PlaceCardProps = {
  place: FlaggedPlace;
  // Another place has opened: the focus comes to its name.
  headingRef: Ref<HTMLHeadingElement>;
};

export function PlaceCard({ place, headingRef }: PlaceCardProps) {
  const { t } = useTranslation('library');
  const { reason, exercise, page, task, content } = place;
  const name = nameOfTheExercise(exercise, page, t);
  // Heard with the name: on a phone only the button of the confirmation tells it otherwise.
  const stateId = useId();
  const isNamed = exercise.number !== null || exercise.title !== null;
  return (
    <>
      <p className={styles.reason}>
        <TriangleAlert aria-hidden className={styles.icon} />
        {/* A reason of a server newer than this page has no name here. */}
        {t([`reasons.${reason}`, 'reasons.other'])}
      </p>
      <div className={styles.card}>
        <div className={styles.about}>
          <h2 ref={headingRef} tabIndex={-1} aria-describedby={stateId} className={styles.name}>
            {isNamed ? t('places.header', { exercise: name, page }) : `${name}.`}
          </h2>{' '}
          <span id={stateId} hidden>
            {t(`places.${stateOf(place)}`)}
          </span>
          {exercise.instruction}
        </div>
        {task === null ? null : (
          <TaskText task={task}>{({ key }) => <b>{key.join(', ') || GAP}</b>}</TaskText>
        )}
        {content === null ? null : <NoTypeContent content={content} />}
      </div>
    </>
  );
}
