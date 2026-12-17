import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackLink } from '../../../shared/components/BackLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { PageHeading } from '../../../shared/components/PageHeading';
import { QuestionDialog } from '../../../shared/components/QuestionDialog';
import { SettingsList } from '../../../shared/components/Settings';
import { TextButton } from '../../../shared/components/TextButton';
import type { LinkGroupResponse } from '../../../shared/models/api';
import { useLanguages } from '../../../shared/services/languages';
import { useLearningLinks } from '../../../shared/services/learningLinks';
import { failureKey } from '../../../shared/services/request';
import { PROFILE_PATH } from '../paths';
import { useLeaveGroup } from '../services/profile';
import styles from './GroupsPage.module.css';

// The groups of a learner come only from links with a teacher: the own learning has none.
export default function GroupsPage() {
  const { t } = useTranslation(['profile', 'common']);
  const links = useLearningLinks();
  const languages = useLanguages();
  const leave = useLeaveGroup();
  const [leaving, setLeaving] = useState<LinkGroupResponse | null>(null);

  if (links.isError && !links.isFetching) {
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
  return (
    <>
      <BackLink to={PROFILE_PATH} />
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
              <TextButton onClick={() => setLeaving(group)}>{t('groups.leave')}</TextButton>
            </div>
          ))}
        </SettingsList>
      )}
      <QuestionDialog
        open={leaving !== null}
        question={t('leave.title')}
        subject={leaving?.name}
        consequence={t('leave.text')}
        action={leave.isPending ? t('common:busy.leave') : t('leave.confirm')}
        variant="danger"
        busy={leave.isPending}
        onConfirm={() => {
          if (leaving !== null) {
            leave.mutate(leaving.id, { onSuccess: () => setLeaving(null) });
          }
        }}
        onCancel={() => setLeaving(null)}
      />
    </>
  );
}
