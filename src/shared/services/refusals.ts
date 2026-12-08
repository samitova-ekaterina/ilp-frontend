import type { TFunction } from 'i18next';
import type { ApiError } from './request';

const SECONDS_IN_A_MINUTE = 60;
const SPARE_TEXT = 'errors.unexpected';

// The server may name no reason and still say how long to wait: the time is kept without the reason.
export type Refusal = {
  code: string | null;
  waitSeconds: number | null;
};

export function refusalOf(error: ApiError): Refusal | null {
  const code = error.problem?.code ?? null;
  return code === null && error.retryAfterSeconds === null
    ? null
    : { code, waitSeconds: error.retryAfterSeconds };
}

// The browser builds the whole phrase, so every language gets its own word order and word forms.
export function waitPhrase(seconds: number, language: string): string {
  const phrase = new Intl.RelativeTimeFormat(language);
  return seconds < SECONDS_IN_A_MINUTE
    ? phrase.format(Math.max(1, seconds), 'second')
    : phrase.format(Math.ceil(seconds / SECONDS_IN_A_MINUTE), 'minute');
}

export function refusalText(refusal: Refusal, t: TFunction, language: string): string {
  // A refusal without a reason has no text of its own either, so it gets the spare text the same way.
  const reason = t([`refusals.${refusal.code}`, SPARE_TEXT]);
  return refusal.waitSeconds === null
    ? reason
    : `${reason} ${t('refusals.wait', { when: waitPhrase(refusal.waitSeconds, language) })}`;
}
