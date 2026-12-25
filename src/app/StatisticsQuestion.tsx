import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QuestionDialog } from '../shared/components/QuestionDialog';
import { SwitchRow } from '../shared/components/SwitchRow';
import { hasTheTexts } from '../shared/i18n/i18n';
import { useMe } from '../shared/services/me';
import { askOnce, useOnItsWay } from '../shared/services/actions';
import { useCancelNotSent } from '../shared/services/owner';
import { useGiveStatisticsConsent } from '../shared/services/statisticsConsent';

// Kept with the data of the user, so Cancel holds until the user signs out and asks again at the next sign-in.
const PUT_OFF_KEY = ['statistics-question-put-off'];

// A user who has turned 18 is asked again about the statistics: the answer given as a minor no longer counts.
export function StatisticsQuestion() {
  const { t } = useTranslation(['profile', 'common']);
  const client = useQueryClient();
  const me = useMe();
  const putOff = useQuery({ queryKey: PUT_OFF_KEY, queryFn: () => false, staleTime: Infinity });
  const consent = useGiveStatisticsConsent();
  // The switch of the profile sends the same choice: while either is on its way, the other waits.
  const onItsWay = useOnItsWay('statistics-consent');
  const cancelNotSent = useCancelNotSent('statistics-consent', consent.reset);
  const [on, setOn] = useState(false);
  const open = me.data?.statisticsConsentQuestionPending === true && putOff.data === false;
  // Without its texts the question is not asked now: the server still waits for the answer next time.
  if (!hasTheTexts('profile')) {
    return null;
  }
  return (
    <QuestionDialog
      open={open}
      question={t('statisticsQuestion.title')}
      consequence={t('statisticsQuestion.text')}
      action={onItsWay ? t('common:busy.save') : t('common:save')}
      busy={onItsWay}
      onConfirm={() => {
        if (askOnce('statistics-consent', on)) {
          consent.mutate(on);
        }
      }}
      onCancel={() => {
        // A choice made by the switch of the profile is not of this window.
        if (consent.isPending) {
          cancelNotSent();
        }
        client.setQueryData(PUT_OFF_KEY, true);
      }}
    >
      <SwitchRow label={t('rows.statistics')} on={on} disabled={onItsWay} onChange={setOn} />
    </QuestionDialog>
  );
}
