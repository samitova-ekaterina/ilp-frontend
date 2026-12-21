import { expect, it } from 'vitest';
import { couldBeAnAddress, EMAIL_MAX, emailRule } from './emailAddress';

it.each(['anna@example.org', 'a@b', '"anna@home"@example.org', 'anna @example.org'])(
  'lets %s go to the server, which checks it in full',
  (address) => {
    expect(couldBeAnAddress(address)).toBe(true);
  },
);

it.each(['anna.example.org', '@example.org', 'anna@', 'anna@exa mple.org', ''])(
  'stops %s before it is sent',
  (address) => {
    expect(couldBeAnAddress(address)).toBe(false);
  },
);

it('tells an empty field, a too long address and no address at all by their own reasons', () => {
  const reasonOf = (text: string) => emailRule.safeParse(text).error?.issues[0]?.message;
  const longest = `${'a'.repeat(EMAIL_MAX - '@example.org'.length)}@example.org`;

  expect(reasonOf('')).toBe('not-blank');
  expect(reasonOf(`a${longest}`)).toBe('size');
  expect(reasonOf('anna.example.org')).toBe('email');
  expect(emailRule.safeParse(longest).success).toBe(true);
  expect(EMAIL_MAX).toBe(254);
});
