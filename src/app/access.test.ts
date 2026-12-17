import { expect, it } from 'vitest';
import type { Role } from '../shared/models/role';
import { learner, teacher, teacherAndLearner } from '../shared/testing/server';
import { homeOf, redirectFor } from './access';

// The role of a page comes from its route, so a test names it as the router would.
function page(address: string, role: Role | null = null, forGuest = false, forEveryone = false) {
  const { pathname, search, hash } = new URL(address, window.location.origin);
  return { pathname, search, hash, forGuest, forEveryone, role };
}

const signIn = (query = '') => page(`/sign-in${query}`, null, true);

it.each(['/lessons', '/today', '/library', '/profile', '/no-such-page'])(
  'sends a guest from the closed page %s to the sign-in page and remembers the page',
  (address) => {
    const where = redirectFor(null, page(address));

    expect(where).toBe(`/sign-in?from=${encodeURIComponent(address)}`);
  },
);

it('remembers the whole address a guest has opened, with what stands after the question mark', () => {
  const where = redirectFor(null, page('/library?level=A2&page=3'));

  expect(where).toBe('/sign-in?from=%2Flibrary%3Flevel%3DA2%26page%3D3');
});

it('remembers the place inside the page a guest has opened', () => {
  const where = redirectFor(null, page('/library?level=A2#content'));

  expect(where).toBe('/sign-in?from=%2Flibrary%3Flevel%3DA2%23content');
});

it('lets a guest see a page for guests', () => {
  const where = redirectFor(null, signIn());

  expect(where).toBeNull();
});

it.each([
  ['a teacher', teacher, '/lessons'],
  ['a learner', learner, '/today'],
  ['a user with both roles', teacherAndLearner, '/lessons'],
  ['a user without a role the application knows', { ...teacher, roles: ['auditor'] }, '/profile'],
])('takes the home page of %s', (_, user, home) => {
  const where = homeOf(user);

  expect(where).toBe(home);
});

it.each([
  ['a teacher', teacher, '/lessons'],
  ['a learner', learner, '/today'],
])('sends %s who is signed in from the sign-in page to the home page', (_, user, home) => {
  const where = redirectFor(user, signIn());

  expect(where).toBe(home);
});

it('returns a user who has signed in to the page that was opened before the sign-in', () => {
  const where = redirectFor(teacher, signIn('?from=%2Flibrary%3Flevel%3DA2%26page%3D3'));

  expect(where).toBe('/library?level=A2&page=3');
});

it('returns a user to the place inside the page that was opened before the sign-in', () => {
  const where = redirectFor(teacher, signIn('?from=%2Flibrary%3Flevel%3DA2%23content'));

  expect(where).toBe('/library?level=A2#content');
});

it('returns a user to the address as the browser reads it', () => {
  const where = redirectFor(teacher, signIn(`?from=${encodeURIComponent('/library/../level')}`));

  expect(where).toBe('/level');
});

it.each([
  ['another site', 'https://example.com/level'],
  ['another site without the protocol', '//example.com/level'],
  ['another site behind a backslash', '/\\example.com/level'],
  ['another site behind a tab the browser drops', '/\t/example.com/level'],
  ['another site behind a line break the browser drops', '/\n/example.com/level'],
  ['another site the browser reads after it has removed a dot', '/.//example.com/level'],
  ['an address the browser cannot read', '//['],
  ['an address of this site that does not start at the root', 'level'],
  ['this site named in full', `${window.location.origin}/level`],
  ['nothing', ''],
])('does not return a user to %s and opens the home page', (_, address) => {
  const where = redirectFor(teacher, signIn(`?from=${encodeURIComponent(address)}`));

  expect(where).toBe('/lessons');
});

it.each([
  ['a teacher', teacher, 'learner'],
  ['a learner', learner, 'teacher'],
] as const)('sends %s from a page of a %s to the home page', (_, user, role) => {
  const where = redirectFor(user, page('/a-page-of-one-role', role));

  expect(where).toBe(homeOf(user));
});

it.each([
  ['a teacher', teacher, 'teacher'],
  ['a teacher', teacher, null],
  ['a learner', learner, 'learner'],
  ['a learner', learner, null],
  ['a user with both roles', teacherAndLearner, 'teacher'],
  ['a user with both roles', teacherAndLearner, 'learner'],
] as const)('lets %s see a page of the role "%s"', (_, user, role) => {
  const where = redirectFor(user, page('/a-page', role));

  expect(where).toBeNull();
});

it.each([
  ['a guest', null],
  ['a signed-in user', teacher],
])('shows a page for everyone to %s where it is', (_who, user) => {
  const where = redirectFor(user, page('/password-reset#a-value', null, false, true));

  expect(where).toBeNull();
});
