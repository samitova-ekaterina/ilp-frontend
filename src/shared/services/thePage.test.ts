import { expect, it } from 'vitest';
import { isTheSameAddress, isThePage, isUnder } from './thePage';

it.each(['/profile/password', '/profile/password/', '/Profile/PASSWORD'])(
  'takes %s for the page, as the router opens it',
  (address) => {
    expect(isThePage(address, '/profile/password')).toBe(true);
  },
);

it.each(['/profile', '/profile/password/new', '/profile/passwords'])(
  'does not take %s for the page',
  (address) => {
    expect(isThePage(address, '/profile/password')).toBe(false);
  },
);

it.each(['/today', '/TODAY', '/today/', '/today/tasks/4'])(
  'takes %s for a page under /today',
  (address) => {
    expect(isUnder(address, '/today')).toBe(true);
  },
);

it.each(['/todays', '/profile', '/'])('does not take %s for a page under /today', (address) => {
  expect(isUnder(address, '/today')).toBe(false);
});

it.each(['/profile/%70assword', '/%70rofile/password', '/profile/pass%77ord/'])(
  'reads %s decoded, as the router does',
  (address) => {
    expect(isThePage(address, '/profile/password')).toBe(true);
  },
);

it.each(['/%74oday', '/%74oday/tasks/4'])('takes %s for a page under /today', (address) => {
  expect(isUnder(address, '/today')).toBe(true);
});

it('keeps a slash written as %2F inside its part of the address', () => {
  expect(isThePage('/profile%2Fpassword', '/profile/password')).toBe(false);
  expect(isUnder('/today%2Ftasks', '/today')).toBe(false);
  expect(isThePage('/profile/pass%2Fword', '/profile/password')).toBe(false);
});

it('reads a part that is not a valid code as it stands', () => {
  expect(isThePage('/profile/%E0%A4%A', '/profile/:part')).toBe(true);
  expect(isThePage('/profile/%E0%A4%A', '/profile/password')).toBe(false);
});

it.each([
  ['/sign-in/', '/sign-in', true],
  ['/profile/name/', '/profile/name', true],
  ['/Sign-In', '/sign-in//', true],
  ['/%73ign-in', '/sign-in', true],
  ['/', '/', true],
  ['/', '/sign-in', false],
  // Its first letter is another one, though its capital is the same.
  ['/sign-in', '/%C5%BFign-in', false],
  ['/profile', '/profile/name', false],
])('says of the addresses %s and %s whether they are of one page: %s', (one, other, same) => {
  expect(isTheSameAddress(one, other)).toBe(same);
  expect(isTheSameAddress(other, one)).toBe(same);
});
