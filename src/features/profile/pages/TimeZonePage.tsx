import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormRefusal } from '../../../shared/components/FormRefusal';
import { Select } from '../../../shared/components/Select';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { useMe } from '../../../shared/services/me';
import { ChangeScreen } from '../components/ChangeScreen';
import styles from '../components/ChangeScreen.module.css';
import { useClosedWhileSending } from '../../../shared/services/closedWhileSending';
import { useChangeProfile } from '../services/profile';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useRefusalLine } from '../services/refusalLine';
import { useBackToTheProfile } from '../services/saved';
import { useSavedUntilThePress } from '../services/savedAtThePress';
import { timeZonesWith } from '../services/timeZones';

type Values = { timeZone: string };

export default function TimeZonePage() {
  const { t } = useTranslation('profile');
  const me = useMe();
  const change = useChangeProfile('time-zone');
  const onItsWay = useOnItsWay('time-zone');
  const back = useBackToTheProfile();
  const saved = me.data?.timeZone ?? '';
  const shown = useSavedUntilThePress<Values>({ timeZone: saved });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    values: shown.values,
    resetOptions: { keepDirtyValues: true },
  });
  const refusal = useRefusalLine(setError, ['timeZone'], 'time-zone');
  const fields = useClosedWhileSending();

  const send = handleSubmit((values) => {
    if (!askOnce('time-zone')) {
      return;
    }
    refusal.clear();
    fields.close();
    shown.keep();
    change.mutate(values, {
      onError: (error) => {
        fields.open();
        refusal.take(error);
      },
      onSuccess: () => {
        fields.open();
        back();
      },
    });
  });

  const options = timeZonesWith(shown.values.timeZone).map((zone) => ({
    value: zone,
    label: zone,
  }));
  const field = register('timeZone');
  return (
    <ChangeScreen
      title={t('rows.timeZone')}
      busy={change.isPending || onItsWay}
      closed={fields.closed}
      waiting={refusal.waiting}
      onSubmit={(event) => void send(event)}
    >
      <div className={styles.lines}>
        <Select
          label={t('rows.timeZone')}
          options={options}
          error={errors.timeZone && fieldErrorText(t, 'timeZone', errors.timeZone.message)}
          {...field}
        />
        {refusal.line ? <FormRefusal text={refusal.line} /> : null}
      </div>
    </ChangeScreen>
  );
}
