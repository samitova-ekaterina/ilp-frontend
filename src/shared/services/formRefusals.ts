import i18n, { type TFunction } from 'i18next';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { SESSION_ENDED } from './me';
import { type ApiError, failureKey, isApiError } from './request';
import { type Refusal, refusalOf, refusalText } from './refusals';

const UNAUTHORIZED = 401;
const BAD_REQUEST = 400;
// The answers about the form itself: what was sent, a name of a rule, a pause. The rest is told by the common handler.
const ANSWERS_ABOUT_THE_FORM = new Set([BAD_REQUEST, UNAUTHORIZED, 409, 429]);
const NO_REASON: Refusal = { code: null, waitSeconds: null };

export function isShownByTheForm(error: unknown): boolean {
  if (!isApiError(error) || !ANSWERS_ABOUT_THE_FORM.has(error.status)) {
    return false;
  }
  return error.status !== UNAUTHORIZED || (error.problem?.code ?? SESSION_ENDED) !== SESSION_ENDED;
}

// The fields of a form are named as the fields of the request, so a refused field gets its error with no table between them.
export function applyRefusal<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): Refusal | null {
  if (!isApiError(error) || !isShownByTheForm(error)) {
    return null;
  }
  const pairs = error.status === BAD_REQUEST ? (error.problem?.errors ?? []) : [];
  if (pairs.length === 0) {
    return refusalOf(error) ?? NO_REASON;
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

// What the words of a refusal name besides the field, as the age of consent of the country chosen.
export type ValuesOfTheTexts = Record<string, string | number | undefined>;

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
  const named = refusal !== null && isShownByTheForm(error);
  const text =
    field !== undefined
      ? fieldErrorText(t, field.field, field.code, values)
      : named
        ? refusalText(refusal, i18n.t)
        : i18n.t(failureKey(error));
  return namedRefusal(i18n.t(name), text);
}
