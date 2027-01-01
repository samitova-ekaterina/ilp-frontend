import type { TFunction } from 'i18next';
import { languageOfTheTexts } from '../i18n/i18n';
import { ApiError, isApiError } from './request';

const SECONDS_IN_A_MINUTE = 60;
const SPARE_TEXT = 'errors.unexpected';

const CONFLICT = 409;
export const CHANGED_ELSEWHERE = 'changed-elsewhere';

// Not sent, because another tab has saved the same data later: told by the form or in a message, as a refusal of the server.
export class ChangedElsewhere extends ApiError {
  constructor() {
    super(CONFLICT, {
      code: CHANGED_ELSEWHERE,
      detail: 'Another tab has saved the same data later.',
      requestId: '',
      status: CONFLICT,
      title: 'Not sent',
    });
  }
}

const UNAUTHORIZED = 401;
export const NO_SESSION_TO_END = 'no-session-to-end';

// A guest has no session that could have ended, so such an answer to a guest is a refusal with no reason named.
export class RefusedToAGuest extends ApiError {
  constructor(refused: ApiError) {
    super(
      UNAUTHORIZED,
      {
        requestId: '',
        ...refused.problem,
        code: NO_SESSION_TO_END,
        detail: 'A guest was answered as a user whose session has ended.',
        status: UNAUTHORIZED,
        title: 'Refused',
      },
      refused,
      refused.retryAfterSeconds,
    );
  }
}

// What the words of a refusal name, as a limit of the server or the age of consent of the country chosen.
export type ValuesOfTheTexts = Record<string, string | number | undefined>;

// The server may name no reason and still say how long to wait: the time is kept without the reason.
export type Refusal = {
  code: string | null;
  waitSeconds: number | null;
};

// "Wait 0 seconds" is still a refusal the user has to see: it is told as one second.
function waitOf({ retryAfterSeconds }: ApiError): number | null {
  return retryAfterSeconds === null ? null : Math.max(1, retryAfterSeconds);
}

export function refusalOf(error: ApiError): Refusal | null {
  const code = error.problem?.code ?? null;
  return code === null && error.retryAfterSeconds === null
    ? null
    : { code, waitSeconds: waitOf(error) };
}

// Found here before anything was sent, as a file that can no longer be read: only the form tells it, since who leaves takes the action back.
export class RefusedHere extends Error {
  readonly code: string;

  constructor(code: string, options?: ErrorOptions) {
    super(`Not sent: ${code}`, options);
    this.name = 'RefusedHere';
    this.code = code;
  }
}

export function isRefusedHere(error: unknown): error is RefusedHere {
  return error instanceof RefusedHere;
}

// The reason of an action that was not carried out, whoever has named it: the server or the application itself.
export function reasonOf(error: unknown): Refusal | null {
  if (isRefusedHere(error)) {
    return { code: error.code, waitSeconds: null };
  }
  return isApiError(error) ? refusalOf(error) : null;
}

// The browser builds the whole phrase, so every language gets its own word order and word forms.
export function waitPhrase(seconds: number, language: string): string {
  const phrase = new Intl.RelativeTimeFormat(language);
  return seconds < SECONDS_IN_A_MINUTE
    ? phrase.format(seconds, 'second')
    : phrase.format(Math.ceil(seconds / SECONDS_IN_A_MINUTE), 'minute');
}

// The pause is said in the language of the texts around it.
export function refusalText(refusal: Refusal, t: TFunction, values: ValuesOfTheTexts = {}): string {
  // A refusal without a reason has no text of its own either, so it gets the spare text the same way.
  const reason = t([`refusals.${refusal.code}`, SPARE_TEXT], values);
  return refusal.waitSeconds === null
    ? reason
    : `${reason} ${t('refusals.wait', { when: waitPhrase(refusal.waitSeconds, languageOfTheTexts()) })}`;
}
