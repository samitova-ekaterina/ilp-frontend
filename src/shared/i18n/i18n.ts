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

export function languageAskedFor(): string {
  return rememberedLanguage() ?? navigator.language;
}

function sectionsInUse(): string[] {
  return [i18n.options.ns ?? []].flat();
}

// Whether the section has its texts in any language: a language that has not come is read in English.
export function hasTheTexts(section: string): boolean {
  return i18n.languages.some((language) => i18n.hasResourceBundle(language, section));
}

// A file of the texts that has failed once is never asked for again by the library itself, only by "reload".
export async function bringTheTexts(section: string): Promise<void> {
  if (!hasTheTexts(section)) {
    void i18n.reloadResources(i18n.languages, section);
  }
  await i18n.loadNamespaces(section);
  if (!hasTheTexts(section)) {
    throw new Error(`The interface texts were not loaded: ${section}`);
  }
}

// The language the screen is turning to, while its files are on their way.
let onItsWay: string | null = null;

// What a new account gets: the last word of the user, also before the screen has turned to it.
export function languageOfTheUser(): string {
  return onItsWay ?? languageOfTheTexts();
}

// Only the code of the language is kept on the device, so the pages before the sign-in open in it next time.
export async function chooseLanguage(language: string): Promise<void> {
  try {
    localStorage.setItem(REMEMBERED_LANGUAGE, language);
  } catch {
    // Nothing to do: the choice still works until the page is closed.
  }
  const before = languageOfTheTexts();
  onItsWay = language;
  const missing = sectionsInUse().filter((section) => !i18n.hasResourceBundle(language, section));
  // The change of the language waits for these files itself.
  void i18n.reloadResources([language], missing);
  await i18n.changeLanguage(language);
  // Asked only now: a page may have been opened while the files were on their way.
  const isLeftBehind = (section: string) =>
    !hasTheTexts(section) && i18n.hasResourceBundle(before, section);
  // English has no other language to be read in: without its file the words of the page would turn into their names.
  // Only the choice made last may go back: the files of an earlier one may come after it.
  if (onItsWay === language && sectionsInUse().some(isLeftBehind)) {
    await i18n.changeLanguage(before);
  }
  if (onItsWay === language) {
    onItsWay = null;
  }
}

// The language the texts of the screen are in: a browser in a language without texts here reads the English ones,
// and the times and the names of months must be in the language of the texts, not of the browser.
export function languageOfTheTexts(): string {
  return i18n.resolvedLanguage ?? FALLBACK_LANGUAGE;
}

i18n.on('languageChanged', () => {
  document.documentElement.lang = languageOfTheTexts();
});

export async function startI18n(): Promise<void> {
  await i18n
    .use(HttpBackend)
    .use(initReactI18next)
    .init({
      lng: languageAskedFor(),
      fallbackLng: FALLBACK_LANGUAGE,
      load: 'languageOnly',
      ns: ['common'],
      defaultNS: 'common',
      backend: { loadPath: `${import.meta.env.BASE_URL}locales/{{lng}}/{{ns}}.json` },
      // React escapes the values itself.
      interpolation: { escapeValue: false },
    });
  if (!hasTheTexts('common')) {
    throw new Error('The interface texts were not loaded: common');
  }
}
