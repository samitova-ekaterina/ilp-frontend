import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Language } from '../models/language';
import { chooseLanguage, languageOfTheTexts } from '../i18n/i18n';
import { useOnItsWay } from '../services/actions';
import { useLanguages } from '../services/languages';
import styles from './LanguageSwitcher.module.css';
import { LoadingPlaceholder } from './LoadingPlaceholder';
import { TextButton } from './TextButton';

function ownName(language: Language): string {
  // A language is named in itself, so a user finds it whatever language the screen is in.
  const name =
    new Intl.DisplayNames([language.code], { type: 'language' }).of(language.code) ?? language.name;
  return name.charAt(0).toLocaleUpperCase(language.code) + name.slice(1);
}

export function LanguageSwitcher() {
  const { t } = useTranslation();
  const languages = useLanguages();
  // The account is being created in the language of the screen: another one chosen now would not reach it.
  const closed = useOnItsWay('registration');

  if (languages.isPending) {
    return <LoadingPlaceholder shape="control" />;
  }
  if (languages.isError || languages.data.length < 2) {
    return null;
  }
  const shown = languageOfTheTexts();
  const others = languages.data.filter((language) => language.code !== shown);
  // With two languages the screen offers the other one; a list of choices waits for a third.
  if (languages.data.length === 2 && others.length === 1) {
    const [other] = others;
    return (
      <TextButton
        lang={other.code}
        disabled={closed}
        onClick={() => void chooseLanguage(other.code)}
      >
        {ownName(other)}
      </TextButton>
    );
  }
  return (
    <div role="group" aria-label={t('language.label')} className={styles.group}>
      {languages.data.map((language) => {
        const chosen = language.code === shown;
        return (
          <button
            key={language.code}
            type="button"
            lang={language.code}
            aria-pressed={chosen}
            className={styles.choice}
            disabled={closed}
            onClick={() => void chooseLanguage(language.code)}
          >
            {chosen ? <Check aria-hidden className={styles.icon} /> : null}
            {ownName(language)}
          </button>
        );
      })}
    </div>
  );
}
