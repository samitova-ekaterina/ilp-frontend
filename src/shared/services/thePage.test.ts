import { expect, it } from 'vitest';
import { isThePage, isUnder } from './thePage';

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
