import { expect, it } from 'vitest';
import { learner, teacher, teacherAndLearner } from '../shared/testing/server';
import { homeOf, redirectFor } from './access';

function page(address: string, forGuest = false) {
  const [pathname, query] = address.split('?');
  return { pathname, search: query === undefined ? '' : `?${query}`, forGuest };
}

const signIn = (query = '') => page(`/sign-in${query}`, true);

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

it('lets a guest see a page for guests', () => {
  const where = redirectFor(null, signIn());

  expect(where).toBeNull();
});

it.each([
  ['a teacher', teacher, '/lessons'],
  ['a learner', learner, '/today'],
  ['a person with both roles', teacherAndLearner, '/lessons'],
  ['a person without a role the application knows', { ...teacher, roles: ['auditor'] }, '/profile'],
])('takes the home page of %s', (_, person, home) => {
  const where = homeOf(person);

  expect(where).toBe(home);
});

it.each([
  ['a teacher', teacher, '/lessons'],
  ['a learner', learner, '/today'],
])('sends %s who is signed in from the sign-in page to the home page', (_, person, home) => {
  const where = redirectFor(person, signIn());

  expect(where).toBe(home);
});

it('returns a person who has signed in to the page that was opened before the sign-in', () => {
  const where = redirectFor(teacher, signIn('?from=%2Flibrary%3Flevel%3DA2%26page%3D3'));

  expect(where).toBe('/library?level=A2&page=3');
});

it.each([
  ['another site', 'https://example.com/lessons'],
  ['another site without the protocol', '//example.com/lessons'],
  ['another site behind a backslash', '/\\example.com'],
  ['an address that does not start at the root', 'lessons'],
  ['nothing', ''],
])('does not return a person to %s and opens the home page', (_, address) => {
  const where = redirectFor(teacher, signIn(`?from=${encodeURIComponent(address)}`));

  expect(where).toBe('/lessons');
});

it.each([
  ['a teacher', teacher, '/today'],
  ['a teacher', teacher, '/level'],
  ['a teacher', teacher, '/today/tasks/4'],
  ['a learner', learner, '/lessons'],
  ['a learner', learner, '/students/7/homework/new'],
])('sends %s from a page of the other role to the home page: %s', (_, person, address) => {
  const where = redirectFor(person, page(address));

  expect(where).toBe(homeOf(person));
});

it.each([
  ['a teacher', teacher, '/lessons/5'],
  ['a teacher', teacher, '/library/upload'],
  ['a learner', learner, '/today'],
  ['a learner', learner, '/profile'],
  ['a learner', learner, '/no-such-page'],
  ['a person with both roles', teacherAndLearner, '/students'],
  ['a person with both roles', teacherAndLearner, '/level'],
])('lets %s see the page %s', (_, person, address) => {
  const where = redirectFor(person, page(address));

  expect(where).toBeNull();
});
