import { type MouseEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { FailureReason } from '../../../shared/components/FailureReason';
import type { FlaggedPlace } from '../../../shared/models/api';
import { useAnyOnItsWay } from '../../../shared/services/actions';
import { CHECK_ACTIONS } from '../services/parsingCheck';
import { confirmationOf } from '../services/placeChoice';
import styles from './PlaceActions.module.css';

type PlaceActionsProps = {
  place: FlaggedPlace;
  onConfirm: (press: MouseEvent) => void;
  onExclude: (press: MouseEvent) => void;
};

export function PlaceActions({ place, onConfirm, onExclude }: PlaceActionsProps) {
  const { t } = useTranslation('library');
  const isBusy = useAnyOnItsWay(CHECK_ACTIONS);
  const [isAnswerAsked, askForAnAnswer] = useState(false);
  const confirmation = confirmationOf(place);
  return (
    <>
      <div className={styles.actions}>
        {confirmation === 'possible' ? (
          <Button variant="accent" busy={isBusy} onClick={onConfirm}>
            {t('places.confirm')}
          </Button>
        ) : null}
        {confirmation === 'noAnswer' ? (
          <Button variant="notYet" busy={isBusy} onClick={() => askForAnAnswer(true)}>
            {t('places.confirm')}
          </Button>
        ) : null}
        {place.actions.includes('exclude') ? (
          <Button variant="secondary" busy={isBusy} onClick={onExclude}>
            {t('places.exclude')}
          </Button>
        ) : null}
      </div>
      {isAnswerAsked && confirmation === 'noAnswer' ? (
        <div role="alert">
          <FailureReason>{t('places.noAnswer')}</FailureReason>
        </div>
      ) : null}
    </>
  );
}
