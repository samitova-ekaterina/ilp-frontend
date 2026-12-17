import { createLucideIcon, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Role } from '../models/role';
import { HOME_OF_ROLE, useCurrentRole } from '../services/currentRole';
import { rolesOf, useMe } from '../services/me';
import { IconButton } from './IconButton';
import styles from './RoleSwitch.module.css';

// A person at a board, drawn as on the frames: the icons of the library have no such picture.
const Teaching = createLucideIcon('teaching', [
  ['rect', { x: '10', y: '3', width: '12', height: '9', rx: '1', key: 'board' }],
  ['path', { d: 'M12.5 6.5h6M12.5 9h4', key: 'lines' }],
  ['circle', { cx: '5.5', cy: '8', r: '2.3', key: 'head' }],
  ['path', { d: 'M2 21v-3.5A3.5 3.5 0 0 1 5.5 14h1.5l3.5-2.5', key: 'body' }],
  ['path', { d: 'M9 21v-5', key: 'leg' }],
]);

type RoleIconsProps = {
  current: Role;
  onChoose: (role: Role) => void;
};

// The two icons of the roles with a slash between them; the current role is pressed.
export function RoleIcons({ current, onChoose }: RoleIconsProps) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('role.label')} className={styles.icons}>
      <IconButton
        bare
        label={t('role.teacher')}
        icon={Teaching}
        pressed={current === 'teacher'}
        onClick={() => onChoose('teacher')}
      />
      <span aria-hidden className={styles.slash}>
        /
      </span>
      <IconButton
        bare
        label={t('role.learner')}
        icon={GraduationCap}
        pressed={current === 'learner'}
        onClick={() => onChoose('learner')}
      />
    </div>
  );
}

type RoleSwitchProps = {
  // The role of the home page the icons stand on.
  role: Role;
};

// Only a user with both roles sees the icons; the other role opens its home page at once.
export function RoleSwitch({ role }: RoleSwitchProps) {
  const me = useMe();
  const chooseRole = useCurrentRole((state) => state.chooseRole);
  const navigate = useNavigate();
  if (!me.data || rolesOf(me.data).length < 2) {
    return null;
  }
  const choose = (chosen: Role) => {
    if (chosen !== role) {
      chooseRole(chosen);
      void navigate(HOME_OF_ROLE[chosen]);
    }
  };
  return <RoleIcons current={role} onChoose={choose} />;
}
