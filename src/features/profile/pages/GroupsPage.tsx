import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { PageHeading } from '../../../shared/components/PageHeading';
import { QuestionDialog } from '../../../shared/components/QuestionDialog';
import { SettingsList } from '../../../shared/components/Settings';
import { TextButton } from '../../../shared/components/TextButton';
import { useLanguages } from '../../../shared/services/languages';
import { useLearningLinks } from '../../../shared/services/learningLinks';
import { askOnce, useOnItsWay } from '../../../shared/services/actions';
import { useCancelNotSent, useNotSentAfterLeaving } from '../../../shared/services/owner';
import { failureKey } from '../../../shared/services/request';
import { BackToTheProfile } from '../components/ChangeScreen';
import { useLeaveGroup } from '../services/profile';
import styles from './GroupsPage.module.css';

// The groups of a learner come only from links with a teacher: the own learning has none.
export default function GroupsPage() {
  const { t } = useTranslation(['profile', 'common']);
  const links = useLearningLinks();
  const languages = useLanguages();
  const leave = useLeaveGroup();
  // One group is left at a time, also when the page was left and opened again meanwhile.
  const leavingOnItsWay = useOnItsWay('leaving-a-group');
  const cancelNotSent = useCancelNotSent('leaving-a-group', leave.reset);
  useNotSentAfterLeaving('leaving-a-group', leave.reset);
  // Its number only: everything else of the group is read from the list.
  const [leaving, setLeaving] = useState<string | null>(null);
  // The answer about one group waits and closes only the question about that group.
  const leavingAsked = leave.isPending && leave.variables === leaving;

  // Read again beside what is on the screen: a failure then leaves the list as known and does not take its place.
  if (links.data === undefined && links.isError && !links.isFetching) {
    return (
      <ErrorMessage
        title={t('common:errors.page.title')}
        reason={t(`common:${failureKey(links.error)}`)}
        action={{ label: t('common:errors.page.tryAgain'), onAction: () => void links.refetch() }}
      />
    );
  }
  const groups = (links.data ?? [])
    .filter((link) => link.kind === 'with_teacher')
    .flatMap((link) =>
      link.groups.map((group) => ({
        group,
        language:
          languages.data?.find((known) => known.code === link.studyLanguage)?.name ??
          link.studyLanguage,
        teacher: link.teacherName,
      })),
    );
  // The question names the group as the list does now: a group renamed meanwhile has its new name in it,
  // and a group gone from the list, left already or removed by the teacher, has no question about leaving it.
  const asking = groups.find(({ group }) => group.id === leaving)?.group ?? null;
  return (
    <>
      <BackToTheProfile />
      <PageHeading>{t('rows.groups')}</PageHeading>
      {links.data === undefined && <LoadingPlaceholder />}
      {links.data !== undefined && groups.length === 0 && (
        <EmptyText>{t('groups.empty')}</EmptyText>
      )}
      {groups.length > 0 && (
        <SettingsList label={t('rows.groups')}>
          {groups.map(({ group, language, teacher }) => (
            <div key={group.id} className={styles.row}>
              <div className={styles.text}>
                <span className={styles.name}>{group.name}</span>
                <span className={styles.line}>
                  {teacher === null ? language : t('groups.line', { language, teacher })}
                </span>
              </div>
              {/* While one group is being left, no question about another one opens over its answer. */}
              <TextButton disabled={leavingOnItsWay} onClick={() => setLeaving(group.id)}>
                {t('groups.leave')}
              </TextButton>
            </div>
          ))}
        </SettingsList>
      )}
      <QuestionDialog
        open={asking !== null}
        question={t('leave.title')}
        subject={asking?.name}
        consequence={t('leave.text')}
        action={leavingAsked ? t('common:busy.leave') : t('leave.confirm')}
        variant="danger"
        busy={leavingOnItsWay}
        onConfirm={() => {
          if (asking !== null && askOnce('leaving-a-group')) {
            const id = asking.id;
            leave.mutate(id, {
              onSuccess: () => setLeaving((asked) => (asked === id ? null : asked)),
            });
          }
        }}
        onCancel={() => {
          cancelNotSent();
          setLeaving(null);
        }}
      />
    </>
  );
}
