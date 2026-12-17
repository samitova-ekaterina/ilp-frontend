import type { TFunction } from 'i18next';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { SESSION_ENDED } from './me';
import { isApiError } from './request';
import { type Refusal, refusalOf } from './refusals';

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
export function fieldErrorText(t: TFunction, field: string, reason: string | undefined): string {
  return t([`fields.${field}.${reason}`, `fields.${reason}`, 'common:fields.check']);
}
