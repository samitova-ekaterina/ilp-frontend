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

// The languages the user can read: the one of the browser and every one the screen has been shown in.
const known = new Set<string>();
// Set by the first file of the English texts that has not come: until then no other language is loaded beside English.
let englishIsMissing = false;

// For the tests: what one of them has met does not reach the next one.
export function forgetTheMissingTexts(): void {
  englishIsMissing = false;
  known.clear();
}

function languageOnly(code: string): string {
  return code.split('-')[0];
}

// A text missing in the language of the screen is read in English, and one missing in English in another language the
// user can read: the names of the texts, which are no words at all, are never shown for that.
function readInstead(): string[] {
  return [FALLBACK_LANGUAGE, ...(englishIsMissing ? known : [])];
}

function languagesInTurn(): string[] {
  return [...new Set([...i18n.languages.slice(0, 1), ...readInstead()])];
}

function languageOfTheSection(section: string): string | undefined {
  return languagesInTurn().find((language) => i18n.hasResourceBundle(language, section));
}

// Whether the section has its texts in any language that would be read.
export function hasTheTexts(section: string): boolean {
  return languageOfTheSection(section) !== undefined;
}

// Read in the language chosen or in English: a section read in another one for want of them is worth asking for again.
export function isReadAsChosen(section: string): boolean {
  const language = languageOfTheSection(section);
  return (
    language === FALLBACK_LANGUAGE || (language !== undefined && language === i18n.languages[0])
  );
}

// A file of the texts that has failed once is never asked for again by the library itself, only by "reload".
export async function bringTheTexts(section: string): Promise<void> {
  if (!isReadAsChosen(section)) {
    void i18n.reloadResources(i18n.languages, section);
  }
  await i18n.loadNamespaces(section);
  const others = languagesInTurn().filter((language) => !i18n.languages.includes(language));
  if (!hasTheTexts(section) && others.length > 0) {
    await i18n.reloadResources(others, section);
  }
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
function remember(language: string): void {
  try {
    localStorage.setItem(REMEMBERED_LANGUAGE, language);
  } catch {
    // Nothing to do: the choice still works until the page is closed.
  }
}

export async function chooseLanguage(language: string): Promise<void> {
  known.add(languageOfTheTexts());
  onItsWay = language;
  const missing = sectionsInUse().filter((section) => !i18n.hasResourceBundle(language, section));
  // The change of the language waits for these files itself.
  void i18n.reloadResources([language], missing);
  await i18n.changeLanguage(language);
  // The files of an earlier choice may come after the later one, which is the one that counts.
  if (onItsWay !== language) {
    return;
  }
  onItsWay = null;
  // Without its common texts the language would not open the application next time.
  if (i18n.hasResourceBundle(language, 'common')) {
    remember(language);
  }
}

// The language the texts of the screen are in: a browser in a language without texts here reads the English ones,
// and the times and the names of months must be in the language of the texts, not of the browser.
export function languageOfTheTexts(): string {
  return languageOfTheSection('common') ?? FALLBACK_LANGUAGE;
}

function tellTheBrowserTheLanguage(): void {
  document.documentElement.lang = languageOfTheTexts();
}

i18n.on('failedLoading', (language) => {
  englishIsMissing ||= language === FALLBACK_LANGUAGE;
});

i18n.on('languageChanged', tellTheBrowserTheLanguage);

export async function startI18n(): Promise<void> {
  known.add(languageOnly(navigator.language));
  await i18n
    .use(HttpBackend)
    .use(initReactI18next)
    .init({
      lng: languageAskedFor(),
      fallbackLng: readInstead,
      load: 'languageOnly',
      ns: ['common'],
      defaultNS: 'common',
      backend: { loadPath: `${import.meta.env.BASE_URL}locales/{{lng}}/{{ns}}.json` },
      // React escapes the values itself.
      interpolation: { escapeValue: false },
    });
  await bringTheTexts('common');
  // The texts may have come in another language than the one asked for.
  tellTheBrowserTheLanguage();
}
