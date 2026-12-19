import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import { currentRoleOf, useCurrentRole } from '../shared/services/currentRole';
import { useMe } from '../shared/services/me';
import styles from './MainMenu.module.css';
import { useOpenedRoute } from './openedRoute';
import { MENU, sectionOf } from './sections';

export function MainMenu() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { role: roleOfPage } = useOpenedRoute();
  const rememberedRole = useCurrentRole((state) => state.role);
  const chooseRole = useCurrentRole((state) => state.chooseRole);
  const rememberSection = useCurrentRole((state) => state.rememberSection);
  const me = useMe();
  // A page of one role, opened by a link or an address, makes that role the current one.
  const role = me.data ? currentRoleOf(me.data, roleOfPage, rememberedRole) : null;
  const section = role === null ? undefined : sectionOf(pathname, role)?.path;

  useEffect(() => {
    if (role !== null) {
      chooseRole(role);
    }
  }, [role, chooseRole]);

  useEffect(() => {
    if (section !== undefined) {
      rememberSection(section);
    }
  }, [section, rememberSection]);

  if (role === null) {
    return null;
  }
  return (
    <nav aria-label={t('menu.label')} className={styles.menu}>
      <ul className={styles.list}>
        {MENU[role].map((item) => (
          <li key={item.path}>
            <NavLink to={item.path} className={styles.item}>
              <item.icon aria-hidden className={styles.icon} />
              {t(item.title)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
