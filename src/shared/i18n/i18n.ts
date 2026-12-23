import i18n from 'i18next';
import HttpBackend from 'i18next-http-backend';
import { initReactI18next } from 'react-i18next';

const FALLBACK_LANGUAGE = 'en';
const REMEMBERED_LANGUAGE = 'ilp.language';

// A browser may refuse to keep anything, in a private window for example: then the language is simply not remembered.
function rememberedLanguage(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_LANGUAGE);
  } catch {
    return null;
  }
}

// Only the code of the language is kept on the device, so the pages before the sign-in open in it next time.
export function chooseLanguage(language: string) {
  try {
    localStorage.setItem(REMEMBERED_LANGUAGE, language);
  } catch {
    // Nothing to do: the choice still works until the page is closed.
  }
  return i18n.changeLanguage(language);
}

// The language the texts of the screen are in: a browser in a language without texts here reads the English ones,
// and the times and the names of months must be in the language of the texts, not of the browser.
export function languageOfTheTexts(): string {
  return i18n.resolvedLanguage ?? FALLBACK_LANGUAGE;
}

i18n.on('languageChanged', () => {
  document.documentElement.lang = languageOfTheTexts();
});

export function startI18n() {
  return i18n
    .use(HttpBackend)
    .use(initReactI18next)
    .init({
      lng: rememberedLanguage() ?? navigator.language,
      fallbackLng: FALLBACK_LANGUAGE,
      load: 'languageOnly',
      ns: ['common'],
      defaultNS: 'common',
      backend: { loadPath: `${import.meta.env.BASE_URL}locales/{{lng}}/{{ns}}.json` },
      // React escapes the values itself.
      interpolation: { escapeValue: false },
    });
}
