import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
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
  const openSection = useCurrentRole((state) => state.openSection);
  const me = useMe();
  // A page of one role, opened by a link or an address, makes that role the current one.
  const role = me.data ? currentRoleOf(me.data, roleOfPage, rememberedRole) : null;
  const section = role === null ? undefined : sectionOf(pathname, role)?.path;

  // Each page opened is remembered anew, also in the same section: another tab may have remembered its own since.
  useEffect(() => {
    if (role !== null && section !== undefined) {
      openSection(role, section);
    } else if (role !== null) {
      chooseRole(role);
    }
  }, [role, section, pathname, openSection, chooseRole]);

  if (role === null) {
    return null;
  }
  return (
    <nav aria-label={t('menu.label')} className={styles.menu}>
      <ul className={styles.list}>
        {MENU[role].map((item) => (
          <li key={item.path}>
            <Link
              to={item.path}
              aria-current={item.path === section ? 'page' : undefined}
              className={styles.item}
            >
              <item.icon aria-hidden className={styles.icon} />
              {t(item.title)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
