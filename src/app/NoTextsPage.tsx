import styles from './AppLayout.module.css';

// The only words kept in the code: the page says them when the file of all the other ones has not come.
export const WORDS_WITHOUT_THE_TEXTS = {
  en: { title: 'This page failed to open', text: 'Reload the page.' },
  ru: { title: 'Страница не открылась', text: 'Обновите страницу.' },
};

export function NoTextsPage({ language }: { language: string }) {
  const known = language.startsWith('ru') ? 'ru' : 'en';
  const { title, text } = WORDS_WITHOUT_THE_TEXTS[known];
  return (
    <div className={styles.main} lang={known} role="alert">
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}
