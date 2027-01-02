import { useTranslation } from 'react-i18next';
import type { FlaggedPlaceContent } from '../../../shared/models/api';
import { partsOf, wordsOfTheBank } from '../services/taskBody';
import styles from './PlaceCard.module.css';

// What parsing has found in an exercise whose type it does not know: only to read, for the decision to exclude it.
export function NoTypeContent({ content }: { content: FlaggedPlaceContent }) {
  const { t } = useTranslation('library');
  const words = wordsOfTheBank(content.sharedBody);
  const answers = content.tasks
    .map(({ number, body }) => ({ number, key: partsOf(body).flatMap(({ key }) => key) }))
    .filter(({ key }) => key.length > 0);
  return (
    <>
      {words.length > 0 ? (
        <section>
          <h3 className={styles.part}>{t('places.words')}</h3>
          <p className={styles.text}>{words.join(', ')}</p>
        </section>
      ) : null}
      {content.tasks.length > 0 ? (
        <section>
          <h3 className={styles.part}>{t('places.tasks')}</h3>
          {content.tasks.map(({ number, text }) => (
            <p key={number} className={styles.text}>
              {number}. {text}
            </p>
          ))}
        </section>
      ) : null}
      {answers.length > 0 ? (
        <section>
          <h3 className={styles.part}>{t('places.key')}</h3>
          {answers.map(({ number, key }) => (
            <p key={number} className={styles.text}>
              {number}. {key.join(', ')}
            </p>
          ))}
        </section>
      ) : null}
    </>
  );
}
