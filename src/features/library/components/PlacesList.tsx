import { Check, CircleQuestionMark, type LucideIcon, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FlaggedPlace } from '../../../shared/models/api';
import { nameOfTheExercise } from '../services/exerciseName';
import { type StateOfAPlace, stateOf } from '../services/placeChoice';
import styles from './PlacesList.module.css';

const ICONS: Record<StateOfAPlace, LucideIcon> = {
  checked: Check,
  notChecked: TriangleAlert,
  notParsed: CircleQuestionMark,
};

type PlacesListProps = {
  places: readonly FlaggedPlace[];
  open: FlaggedPlace;
  onOpen: (place: FlaggedPlace) => void;
};

// All the places at once, beside the open one: only on a computer.
export function PlacesList({ places, open, onOpen }: PlacesListProps) {
  const { t } = useTranslation('library');
  return (
    <nav aria-label={t('places.label')}>
      <ul className={styles.list}>
        {places.map((place) => {
          const exercise = nameOfTheExercise(place.exercise, place.page, t);
          const state = stateOf(place);
          const Icon = ICONS[state];
          return (
            <li key={place.id}>
              <button
                type="button"
                aria-current={place === open || undefined}
                className={styles.place}
                onClick={() => onOpen(place)}
              >
                <span className={styles.name}>
                  {place.task === null
                    ? exercise
                    : t('places.task', { exercise, task: place.task.number })}
                </span>{' '}
                <Icon
                  role="img"
                  aria-label={t(`places.${state}`)}
                  className={`${styles.icon} ${styles[state]}`}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
