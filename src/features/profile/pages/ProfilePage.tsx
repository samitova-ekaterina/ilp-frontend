import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Button } from '../../../shared/components/Button';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { QuestionDialog } from '../../../shared/components/QuestionDialog';
import {
  SettingsAction,
  SettingsInfo,
  SettingsLink,
  SettingsList,
} from '../../../shared/components/Settings';
import { SwitchRow } from '../../../shared/components/SwitchRow';
import type { MeResponse } from '../../../shared/models/api';
import { useLanguages } from '../../../shared/services/languages';
import { useLearningLinks } from '../../../shared/services/learningLinks';
import { rolesOf } from '../../../shared/models/role';
import { useMe } from '../../../shared/services/me';
import { useSignOut } from '../../../shared/services/session';
import { useCancelNotSent, useNotSentAfterLeaving } from '../../../shared/services/owner';
import { askOnce, useChoiceOnItsWay, useOnItsWay } from '../../../shared/services/actions';
import { useGiveStatisticsConsent } from '../../../shared/services/statisticsConsent';
import { PasswordForm } from '../components/PasswordForm';
import {
  EMAIL_PATH,
  GROUPS_PATH,
  LANGUAGE_PATH,
  NAME_PATH,
  PASSWORD_PATH,
  TIME_ZONE_PATH,
} from '../paths';
import { usePasswordInTheRow } from '../services/passwordLayout';
import { useStartRole } from '../services/profile';
import styles from './ProfilePage.module.css';
import { isThePage } from '../../../shared/services/thePage';

function StatisticsRow({ user }: { user: MeResponse }) {
  const { t } = useTranslation('profile');
  const consent = useGiveStatisticsConsent();
  // The switch shows the choice on its way, from here or from the question after 18, and the saved one after the answer.
  const onItsWay = useChoiceOnItsWay('statistics-consent');
  const on = onItsWay === null ? user.statisticsConsent : onItsWay.value === true;
  return (
    <SwitchRow
      label={t('rows.statistics')}
      on={on}
      disabled={onItsWay !== null}
      onChange={(given) => {
        if (askOnce('statistics-consent', given)) {
          consent.mutate(given);
        }
      }}
    />
  );
}

function GroupsRow() {
  const { t } = useTranslation('profile');
  const links = useLearningLinks();
  const count = links.data
    ?.filter((link) => link.kind === 'with_teacher')
    .flatMap((link) => link.groups).length;
  return (
    <SettingsLink
      to={GROUPS_PATH}
      label={t('rows.groups')}
      value={count === undefined ? undefined : t('rows.groupCount', { count })}
    />
  );
}

type Kind = 'teaching' | 'learning';

const ROLE_OF = { teaching: 'teacher', learning: 'learner' } as const;

type RoleRowProps = {
  kind: Kind;
  has: boolean;
  onAsk: (kind: Kind) => void;
};

// A role the user has is marked and cannot be pressed: the server has no way to take it back.
function RoleRow({ kind, has, onAsk }: RoleRowProps) {
  const { t } = useTranslation('profile');
  const label = t(kind === 'teaching' ? 'rows.teach' : 'rows.learn');
  return has ? (
    <SettingsInfo label={label} value={t('rows.on')} checkMark />
  ) : (
    <SettingsAction onClick={() => onAsk(kind)}>{label}</SettingsAction>
  );
}

type RoleQuestionProps = {
  kind: Kind | null;
  start: ReturnType<typeof useStartRole>;
  onClose: () => void;
};

// Cancel closes the window also while the server answers; the message still comes with the answer.
// A role not asked for yet, without the network for example, is then not asked for at all,
// and neither is it when the page is left with the window open, by Back of the browser.
function RoleQuestion({ kind, start, onClose }: RoleQuestionProps) {
  const { t } = useTranslation(['profile', 'common']);
  const texts = kind === 'learning' ? 'learn' : 'teach';
  const action = kind ?? 'teaching';
  const onItsWay = useOnItsWay(action);
  const cancelNotSent = useCancelNotSent(action, start.reset);
  useNotSentAfterLeaving(action, start.reset);
  return (
    <QuestionDialog
      open={kind !== null}
      question={t(`${texts}.title`)}
      consequence={t(`${texts}.text`)}
      action={onItsWay ? t('common:busy.start') : t(`${texts}.confirm`)}
      busy={onItsWay}
      onConfirm={() => {
        if (askOnce(action)) {
          start.mutate(undefined, { onSuccess: onClose });
        }
      }}
      onCancel={() => {
        cancelNotSent();
        onClose();
      }}
    />
  );
}

export default function ProfilePage() {
  const { t } = useTranslation(['profile', 'common']);
  const me = useMe();
  const languages = useLanguages();
  const signOut = useSignOut();
  const signingOut = useOnItsWay('sign-out');
  const startTeaching = useStartRole('teaching');
  const startLearning = useStartRole('learning');
  const [asking, setAsking] = useState<Kind | null>(null);
  const { pathname } = useLocation();
  const passwordInTheRow = usePasswordInTheRow() && isThePage(pathname, PASSWORD_PATH);
  const user = me.data;
  if (!user) {
    return <PageHeading>{t('common:menu.profile')}</PageHeading>;
  }
  const roles = rolesOf(user);
  const language = languages.data?.find((known) => known.code === user.interfaceLanguage);
  // A role the user has got meanwhile, in another tab for example, is not asked about any more.
  const question = asking !== null && !roles.includes(ROLE_OF[asking]) ? asking : null;
  return (
    <>
      <PageHeading>{t('common:menu.profile')}</PageHeading>
      <div className={styles.columns}>
        <div className={styles.column}>
          <SettingsList>
            <SettingsLink
              to={NAME_PATH}
              label={t('rows.name')}
              value={user.displayName ?? t('rows.nameEmpty')}
            />
            {user.emailConfirmed ? (
              <SettingsInfo label={t('rows.email')} value={user.email} />
            ) : (
              <SettingsLink to={EMAIL_PATH} label={t('rows.email')} value={user.email} />
            )}
            {passwordInTheRow ? (
              <PasswordForm inline />
            ) : (
              <SettingsLink to={PASSWORD_PATH} label={t('rows.password')} />
            )}
          </SettingsList>
        </div>
        <div className={styles.column}>
          <SettingsList>
            <SettingsLink
              to={LANGUAGE_PATH}
              label={t('rows.language')}
              value={language?.name ?? user.interfaceLanguage}
            />
            <SettingsLink to={TIME_ZONE_PATH} label={t('rows.timeZone')} value={user.timeZone} />
            <StatisticsRow user={user} />
          </SettingsList>
          {(roles.length > 0 || user.ageGroup === 'adult') && (
            <SettingsList>
              {roles.includes('learner') && <GroupsRow />}
              {user.ageGroup === 'adult' && (
                <RoleRow kind="teaching" has={roles.includes('teacher')} onAsk={setAsking} />
              )}
              {roles.includes('teacher') && (
                <RoleRow kind="learning" has={roles.includes('learner')} onAsk={setAsking} />
              )}
            </SettingsList>
          )}
        </div>
      </div>
      <RoleQuestion
        kind={question}
        start={asking === 'learning' ? startLearning : startTeaching}
        onClose={() => setAsking(null)}
      />
      <MainActions>
        <Button
          variant="secondary"
          disabled={signingOut}
          onClick={() => {
            if (askOnce('sign-out')) {
              signOut.mutate();
            }
          }}
        >
          {t('rows.signOut')}
        </Button>
      </MainActions>
    </>
  );
}
