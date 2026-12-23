import { afterEach, expect, it, vi } from 'vitest';
import { learner, teacher, teacherAndLearner } from '../testing/server';
import { currentRoleOf, HOME_OF_ROLE, rememberedOnTheDevice, useCurrentRole } from './currentRole';

afterEach(() => {
  vi.restoreAllMocks();
});

it('makes a user with both roles a teacher on a new device', () => {
  const role = currentRoleOf(teacherAndLearner, null);

  expect(role).toBe('teacher');
});

it.each(['teacher', 'learner'] as const)(
  'takes the remembered role %s of a user with both roles',
  (remembered) => {
    const role = currentRoleOf(teacherAndLearner, remembered);

    expect(role).toBe(remembered);
  },
);

it.each([
  ['a teacher', teacher, 'learner', 'teacher'],
  ['a learner', learner, 'teacher', 'learner'],
] as const)('gives %s the only role, whatever is remembered', (_, user, remembered, own) => {
  const role = currentRoleOf(user, remembered);

  expect(role).toBe(own);
});

it('takes the first wish the user has and passes over a wish the user does not have', () => {
  const role = currentRoleOf(learner, 'teacher', null, 'learner');

  expect(role).toBe('learner');
});

it('gives no role to a user without a role the application knows', () => {
  const role = currentRoleOf({ ...teacher, roles: ['auditor'] }, 'teacher');

  expect(role).toBeNull();
});

it('opens the lessons for a teacher and the daily queue for a learner', () => {
  expect(HOME_OF_ROLE).toEqual({ teacher: '/lessons', learner: '/today' });
});

it('reads the codes of the role and of the section the device keeps', () => {
  localStorage.setItem('ilp.role', 'learner');
  localStorage.setItem('ilp.section', '/profile');

  const memory = rememberedOnTheDevice();

  expect(memory).toEqual({ role: 'learner', section: '/profile' });
});

it('takes no role from a word on the device that is not a role', () => {
  localStorage.setItem('ilp.role', 'admin');

  const memory = rememberedOnTheDevice();

  expect(memory).toEqual({ role: null, section: null });
});

it('keeps the chosen role and section on the device', () => {
  useCurrentRole.getState().chooseRole('learner');
  useCurrentRole.getState().openSection('learner', '/today');

  expect(useCurrentRole.getState()).toMatchObject({ role: 'learner', section: '/today' });
  expect(localStorage.getItem('ilp.role')).toBe('learner');
  expect(localStorage.getItem('ilp.section')).toBe('/today');
});

it('does not write the device again for a role or a section it already keeps', () => {
  useCurrentRole.getState().chooseRole('teacher');
  useCurrentRole.getState().openSection('teacher', '/lessons');
  const write = vi.spyOn(Storage.prototype, 'setItem');

  useCurrentRole.getState().chooseRole('teacher');
  useCurrentRole.getState().openSection('teacher', '/lessons');

  expect(write).not.toHaveBeenCalled();
});

it('still works for the open page when the browser keeps nothing', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('The browser keeps nothing.');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('The browser keeps nothing.');
  });

  useCurrentRole.getState().chooseRole('learner');
  useCurrentRole.getState().openSection('learner', '/profile');

  expect(rememberedOnTheDevice()).toEqual({ role: null, section: null });
  expect(useCurrentRole.getState()).toMatchObject({ role: 'learner', section: '/profile' });
});

it('keeps the role and the section opened here together, also when another tab has kept others since', () => {
  useCurrentRole.getState().openSection('teacher', '/lessons');
  localStorage.setItem('ilp.role', 'learner');
  localStorage.setItem('ilp.section', '/today');

  useCurrentRole.getState().openSection('teacher', '/lessons');

  expect(rememberedOnTheDevice()).toEqual({ role: 'teacher', section: '/lessons' });
});

it('keeps the role chosen here also when another tab has kept another one since', () => {
  useCurrentRole.getState().chooseRole('teacher');
  localStorage.setItem('ilp.role', 'learner');

  useCurrentRole.getState().chooseRole('teacher');

  expect(rememberedOnTheDevice().role).toBe('teacher');
});
