import i18n, { type TFunction } from 'i18next';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { isTheEndOfTheSession } from './me';
import { type ApiError, failureKey, isApiError } from './request';
import {
  isRefusedHere,
  reasonOf,
  type Refusal,
  refusalOf,
  refusalText,
  type ValuesOfTheTexts,
} from './refusals';

const UNAUTHORIZED = 401;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
// The answers about the form itself: what was sent, its size or its kind, a name of a rule, a pause. The rest is told by the common handler.
const ANSWERS_ABOUT_THE_FORM = new Set([BAD_REQUEST, UNAUTHORIZED, 409, 413, 415, 429]);
const NO_REASON: Refusal = { code: null, waitSeconds: null };

export function isShownByTheForm(error: unknown): boolean {
  if (isRefusedHere(error)) {
    return true;
  }
  if (!isApiError(error) || !ANSWERS_ABOUT_THE_FORM.has(error.status)) {
    return false;
  }
  return !isTheEndOfTheSession(error);
}

// A form counts the pause of its action whatever has asked for it, as a server on the way that is out of work.
export function isAPauseOfTheServer(error: unknown): boolean {
  return isApiError(error) && error.retryAfterSeconds !== null;
}

// The fields of a form are named as the fields of the request, so a refused field gets its error with no table between them.
export function applyRefusal<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): Refusal | null {
  if (!isShownByTheForm(error)) {
    return null;
  }
  const pairs =
    isApiError(error) && error.status === BAD_REQUEST ? (error.problem?.errors ?? []) : [];
  if (pairs.length === 0) {
    return reasonOf(error) ?? NO_REASON;
  }
  const ours = pairs.filter((pair) => fields.includes(pair.field as Path<T>));
  ours.forEach((pair, index) => {
    setError(
      pair.field as Path<T>,
      { type: 'server', message: pair.code },
      { shouldFocus: index === 0 },
    );
  });
  return ours.length === 0 ? NO_REASON : null;
}

// The text of a reason: of this field, then of any field, then the one for every field.
export function fieldErrorText(
  t: TFunction,
  field: string,
  reason: string | undefined,
  values: ValuesOfTheTexts = {},
): string {
  return t([`fields.${field}.${reason}`, `fields.${reason}`, 'common:fields.check'], values);
}

// "Role: Check this field." - a refusal told where its field or its form is not seen.
export function namedRefusal(name: string, text: string): string {
  // The words under a field stand there without a full stop.
  const sentence = /[.!?]$/.test(text) ? text : `${text}.`;
  return i18n.t('refusals.ofAForm', { form: name, text: sentence });
}

// "Name: At most 100 characters." - the refusal of a form the user has left, with the name of the form.
// The name is a key with its file of texts, as "profile:rows.name": the texts of the fields are in the same file.
export function refusalOfALeftForm(
  error: ApiError,
  name: string,
  values?: ValuesOfTheTexts,
): string {
  const t = i18n.getFixedT(null, name.split(':')[0]);
  const field = error.status === BAD_REQUEST ? error.problem?.errors?.at(0) : undefined;
  const refusal = refusalOf(error);
  // No access is told by the common handler, and with its reason: a form that was left keeps the reason too.
  const named =
    refusal !== null &&
    (isShownByTheForm(error) || error.status === FORBIDDEN || isAPauseOfTheServer(error));
  const text =
    field !== undefined
      ? fieldErrorText(t, field.field, field.code, values)
      : named
        ? refusalText(refusal, i18n.t, values)
        : i18n.t(failureKey(error));
  return namedRefusal(i18n.t(name), text);
}
