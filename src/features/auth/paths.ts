import type { LetterAction } from '../../shared/services/actions';

// The pages of a guest and the pages of the links from letters, named in one place.
export const FORGOT_PASSWORD_PATH = '/forgot-password';
export const PASSWORD_RESET_PATH = '/password-reset';
export const EMAIL_CONFIRMATION_PATH = '/email-confirmation';

export const LETTER_PAGES: [LetterAction, string][] = [
  ['email-confirmation', EMAIL_CONFIRMATION_PATH],
  ['password-reset', PASSWORD_RESET_PATH],
];
