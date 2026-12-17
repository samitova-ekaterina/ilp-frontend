import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import type { Problem } from '../models/api';
import { applyRefusal, fieldErrorText, isShownByTheForm } from './formRefusals';
import { ApiError, NETWORK_FAILURE } from './request';

type Values = { email: string; password: string };
const FIELDS = ['email', 'password'] as const;

function refused(
  status: number,
  code: string | null,
  errors?: Problem['errors'],
  retryAfterSeconds: number | null = null,
): ApiError {
  const problem: Problem | null =
    code === null
      ? null
      : { code, detail: 'A prepared refusal.', requestId: 'prepared', status, title: code, errors };
  return new ApiError(status, problem, undefined, retryAfterSeconds);
}

describe('which refusals a form shows itself', () => {
  it.each([
    [
      'a field to correct',
      refused(400, 'common.bad-request', [{ field: 'email', code: 'not-blank' }]),
    ],
    ['a text the server cannot read', refused(400, 'common.bad-request')],
    ['wrong data of a sign-in', refused(401, 'auth.invalid-credentials')],
    ['a taken e-mail', refused(409, 'user.email-taken')],
    ['a pause', refused(429, 'auth.too-many-attempts', undefined, 58)],
  ])('shows %s', (_, error) => {
    expect(isShownByTheForm(error)).toBe(true);
  });

  it.each([
    ['the end of the session', refused(401, 'auth.unauthenticated')],
    ['a 401 the server has not described', refused(401, null)],
    ['no access', refused(403, 'auth.forbidden')],
    ['nothing found', refused(404, 'common.not-found')],
    ['a failure of the server', refused(500, 'common.internal-error')],
    ['a lost connection', new ApiError(NETWORK_FAILURE, null)],
    ['a failure that is not an answer', new Error('broken')],
  ])('leaves %s to the common handler', (_, error) => {
    expect(isShownByTheForm(error)).toBe(false);
  });
});

describe('a refusal put into the form', () => {
  it('puts no field of a refusal that is not about the fields, even when it names fields', () => {
    const setError = vi.fn();
    const error = refused(409, 'auth.email-taken', [{ field: 'email', code: 'taken' }]);

    const forTheForm = applyRefusal<Values>(error, setError, FIELDS);

    expect(forTheForm).toEqual({ code: 'auth.email-taken', waitSeconds: null });
    expect(setError).not.toHaveBeenCalled();
  });

  it('gives a refusal without a reason when the server sent a text that could not be read', () => {
    const setError = vi.fn();

    const forTheForm = applyRefusal<Values>(refused(400, null), setError, FIELDS);

    expect(forTheForm).toEqual({ code: null, waitSeconds: null });
    expect(setError).not.toHaveBeenCalled();
  });

  it('puts each field of the answer under its own field and the focus into the first one', () => {
    const setError = vi.fn();
    const error = refused(400, 'common.bad-request', [
      { field: 'password', code: 'size' },
      { field: 'email', code: 'not-blank' },
    ]);

    const forTheForm = applyRefusal<Values>(error, setError, FIELDS);

    expect(forTheForm).toBeNull();
    expect(setError.mock.calls).toEqual([
      ['password', { type: 'server', message: 'size' }, { shouldFocus: true }],
      ['email', { type: 'server', message: 'not-blank' }, { shouldFocus: false }],
    ]);
  });

  it('puts only the fields the form has and leaves the others out', () => {
    const setError = vi.fn();
    const error = refused(400, 'common.bad-request', [
      { field: 'timeZone', code: 'unknown' },
      { field: 'email', code: 'email' },
    ]);

    const forTheForm = applyRefusal<Values>(error, setError, FIELDS);

    expect(forTheForm).toBeNull();
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith(
      'email',
      { type: 'server', message: 'email' },
      { shouldFocus: true },
    );
  });

  it('gives the form a refusal without a reason when no field of the answer is in the form', () => {
    const setError = vi.fn();
    const error = refused(400, 'common.bad-request', [{ field: 'timeZone', code: 'unknown' }]);

    const forTheForm = applyRefusal<Values>(error, setError, FIELDS);

    expect(forTheForm).toEqual({ code: null, waitSeconds: null });
    expect(setError).not.toHaveBeenCalled();
  });

  it('gives the form the text the server cannot read as a refusal of the whole form', () => {
    const setError = vi.fn();

    const forTheForm = applyRefusal<Values>(
      refused(400, 'common.bad-request', []),
      setError,
      FIELDS,
    );

    expect(forTheForm).toEqual({ code: 'common.bad-request', waitSeconds: null });
    expect(setError).not.toHaveBeenCalled();
  });

  it.each([
    [
      refused(401, 'auth.invalid-credentials'),
      { code: 'auth.invalid-credentials', waitSeconds: null },
    ],
    [refused(409, 'user.email-taken'), { code: 'user.email-taken', waitSeconds: null }],
    [
      refused(429, 'auth.too-many-attempts', undefined, 58),
      { code: 'auth.too-many-attempts', waitSeconds: 58 },
    ],
    [refused(429, null, undefined, 30), { code: null, waitSeconds: 30 }],
    [refused(409, null), { code: null, waitSeconds: null }],
  ])('gives the form a refusal with a name: %o', (error, refusal) => {
    const setError = vi.fn();

    expect(applyRefusal<Values>(error, setError, FIELDS)).toEqual(refusal);
    expect(setError).not.toHaveBeenCalled();
  });

  it.each([
    refused(401, 'auth.unauthenticated'),
    refused(500, 'common.internal-error'),
    new ApiError(NETWORK_FAILURE, null),
    new Error('broken'),
  ])('gives the form nothing that the common handler tells: %o', (error) => {
    const setError = vi.fn();

    expect(applyRefusal<Values>(error, setError, FIELDS)).toBeNull();
    expect(setError).not.toHaveBeenCalled();
  });
});

it('looks for the text of a reason under the field, then for any field, then the one for every field', () => {
  const t = vi.fn(() => 'the text') as unknown as TFunction;

  const text = fieldErrorText(t, 'password', 'size');

  expect(text).toBe('the text');
  expect(t).toHaveBeenCalledWith(['fields.password.size', 'fields.size', 'common:fields.check']);
});
