import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import styles from './MainMenu.module.css';
import { useMenuRole } from './menuRole';
import { MENU, roleOfPath } from './sections';

export function MainMenu() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const roleOfPage = roleOfPath(pathname);
  const rememberedRole = useMenuRole((state) => state.role);
  const remember = useMenuRole((state) => state.remember);

  useEffect(() => {
    if (roleOfPage !== null) {
      remember(roleOfPage);
    }
  }, [roleOfPage, remember]);

  return (
    <nav aria-label={t('menu.label')} className={styles.menu}>
      <p className={styles.product}>{t('productName')}</p>
      <ul className={styles.list}>
        {MENU[roleOfPage ?? rememberedRole].map((section) => (
          <li key={section.path}>
            <NavLink to={section.path} className={styles.item}>
              <section.icon aria-hidden className={styles.icon} />
              <span className={styles.short}>{t(section.short)}</span>
              <span className={styles.full}>{t(section.full)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
