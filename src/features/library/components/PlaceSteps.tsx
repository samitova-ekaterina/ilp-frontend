import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../../../shared/components/IconButton';
import type { FlaggedPlace } from '../../../shared/models/api';
import { stateOf } from '../services/placeChoice';
import styles from './PlaceSteps.module.css';

type PlaceStepsProps = {
  places: readonly FlaggedPlace[];
  open: FlaggedPlace;
  onOpen: (place: FlaggedPlace) => void;
};

// The arrows go through all the places in a circle, checked ones too.
export function PlaceSteps({ places, open, onOpen }: PlaceStepsProps) {
  const { t } = useTranslation('library');
  const at = places.indexOf(open);
  const isAlone = places.length < 2;
  const step = (by: number) => onOpen(places.at((at + by) % places.length)!);
  return (
    <div className={styles.steps}>
      <IconButton
        bare
        label={t('places.previous')}
        icon={ChevronLeft}
        disabled={isAlone}
        onClick={() => step(-1)}
      />
      <span className={styles.counter}>
        {stateOf(open) === 'notParsed'
          ? t('places.notParsed')
          : t('places.counter', { current: at + 1, total: places.length })}
      </span>
      <IconButton
        bare
        label={t('places.next')}
        icon={ChevronRight}
        disabled={isAlone}
        onClick={() => step(1)}
      />
    </div>
  );
}
