import { afterEach, expect, it, vi } from 'vitest';
import {
  actOnAChangeOfTheUser,
  ACTION_DONE_KEY,
  listenToTheActionsDone,
  listenToTheCorrections,
  tellTheActionDone,
  tellTheCorrection,
  canHearTheOtherTabs,
  listenToTheChangesOfTheProfile,
  listenToTheChangesOfTheLinks,
  listenToTheNewPasswords,
  listenToTheOtherTabs,
  PROFILE_CHANGED,
  tellTheChangeOfTheProfile,
  tellTheChangeOfTheLinks,
  tellTheNewPassword,
  tellTheOtherTabs,
  USER_CHANGED,
  USER_CHANGED_KEY,
  USER_CHANNEL,
} from './otherTabs';

// Another tab of the same browser: a channel of its own with the same name.
const anotherTab = new BroadcastChannel(USER_CHANNEL);

function heardByAnotherTab(): Promise<unknown> {
  return new Promise((resolve) =>
    anotherTab.addEventListener('message', (event) => resolve(event.data), { once: true }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('tells the other tabs that the user has changed and names nothing of the user', async () => {
  const heard = heardByAnotherTab();

  tellTheOtherTabs();

  await expect(heard).resolves.toBe(USER_CHANGED);
});

it('hears the message of another tab', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);

  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  stop();
});

it('takes no other message for a change of the user', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);

  anotherTab.postMessage('something else');
  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  stop();
});

it('stops hearing when the listener is taken away', async () => {
  const stopped = vi.fn();
  const listening = vi.fn();
  listenToTheOtherTabs(stopped)();
  const stop = listenToTheOtherTabs(listening);

  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(listening).toHaveBeenCalledOnce());
  expect(stopped).not.toHaveBeenCalled();
  stop();
});

it('does not hear its own message', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);
  const heard = heardByAnotherTab();

  tellTheOtherTabs();
  await heard;
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(onChange).not.toHaveBeenCalled();
  stop();
});

it('tells and hears through the storage of the browser where the channel is missing', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onChange = vi.fn();
  const stop = withoutTheChannel.listenToTheOtherTabs(onChange);

  withoutTheChannel.tellTheOtherTabs();
  const told = localStorage.getItem(USER_CHANGED_KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: 'ilp.role', newValue: 'teacher' }));
  expect(onChange).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent('storage', { key: USER_CHANGED_KEY, newValue: 'x' }));

  expect(USER_CHANGED_KEY).toBe('ilp.user-changed');
  expect(told).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(onChange).toHaveBeenCalledOnce();
  // A message through the storage may never come, so a change is checked before it is sent.
  expect(withoutTheChannel.canHearTheOtherTabs()).toBe(false);
  stop();
  window.dispatchEvent(new StorageEvent('storage', { key: USER_CHANGED_KEY, newValue: 'y' }));
  expect(onChange).toHaveBeenCalledOnce();
});

it('tells a new value each time, so every change reaches the other tabs', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');

  withoutTheChannel.tellTheOtherTabs();
  const first = localStorage.getItem(USER_CHANGED_KEY);
  withoutTheChannel.tellTheOtherTabs();

  expect(localStorage.getItem(USER_CHANGED_KEY)).not.toBe(first);
});

it('has no way to the other tabs when the browser refuses the channel and the storage', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('The storage is refused.');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('The storage is refused.');
  });
  const withoutAnyWay = await import('./otherTabs');
  const onChange = vi.fn();

  withoutAnyWay.tellTheOtherTabs();
  const stop = withoutAnyWay.listenToTheOtherTabs(onChange);

  expect(withoutAnyWay.canHearTheOtherTabs()).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
  stop();
  vi.restoreAllMocks();
});

it('keeps telling through the storage after it has once refused a message', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The storage is full.', 'QuotaExceededError');
  });
  expect(() => withoutTheChannel.tellTheOtherTabs()).not.toThrow();
  full.mockRestore();

  withoutTheChannel.tellTheOtherTabs();

  expect(localStorage.getItem(USER_CHANGED_KEY)).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
});

it('can hear the other tabs through the channel', () => {
  expect(canHearTheOtherTabs()).toBe(true);
});

it('acts on a change found by the tab itself as on a message, for every listener still listening', () => {
  const first = vi.fn();
  const second = vi.fn();
  const stopFirst = listenToTheOtherTabs(first);
  const stopSecond = listenToTheOtherTabs(second);
  stopSecond();

  actOnAChangeOfTheUser();

  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
  stopFirst();
});

const CORRECTION = { address: 'anna.new@example.com', state: 'accepted' } as const;

it('keeps a change found by the tab itself to itself: a tab that shows the new user already loses nothing', async () => {
  const told = vi.fn();
  anotherTab.addEventListener('message', told);

  actOnAChangeOfTheUser();
  tellTheCorrection(CORRECTION);

  await vi.waitFor(() => expect(told).toHaveBeenCalled());
  expect(told).toHaveBeenCalledOnce();
  anotherTab.removeEventListener('message', told);
});

it('tells the other tabs of a correction of the own address, apart from a change of the user', async () => {
  const heard = heardByAnotherTab();
  const onChange = vi.fn();
  const stopTheChange = listenToTheOtherTabs(onChange);
  const onCorrection = vi.fn();
  const stop = listenToTheCorrections(onCorrection);

  tellTheCorrection(CORRECTION);
  anotherTab.postMessage(USER_CHANGED);
  anotherTab.postMessage(null);
  anotherTab.postMessage({ state: 'accepted' });
  anotherTab.postMessage(CORRECTION);

  await expect(heard).resolves.toEqual(CORRECTION);
  await vi.waitFor(() => expect(onCorrection).toHaveBeenCalled());
  expect(onCorrection.mock.calls).toEqual([[CORRECTION]]);
  expect(onChange).toHaveBeenCalledOnce();
  stop();
  stopTheChange();
});

it('no longer hears a correction once it has stopped listening', async () => {
  const stopped = vi.fn();
  listenToTheCorrections(stopped)();
  const listening = vi.fn();
  const stop = listenToTheCorrections(listening);

  anotherTab.postMessage(CORRECTION);

  await vi.waitFor(() => expect(listening).toHaveBeenCalledOnce());
  expect(stopped).not.toHaveBeenCalled();
  stop();
});

it('writes no address into the storage: an accepted correction is told there as a change of the user', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onCorrection = vi.fn();
  const stop = withoutTheChannel.listenToTheCorrections(onCorrection);

  withoutTheChannel.tellTheCorrection({ ...CORRECTION, state: 'sent' });
  withoutTheChannel.tellTheCorrection({ ...CORRECTION, state: 'failed' });
  const before = localStorage.length;
  withoutTheChannel.tellTheCorrection(CORRECTION);
  window.dispatchEvent(new StorageEvent('storage', { key: USER_CHANGED_KEY, newValue: 'x' }));

  expect(before).toBe(0);
  expect(localStorage).toHaveLength(1);
  expect(localStorage.getItem(USER_CHANGED_KEY)).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(onCorrection).not.toHaveBeenCalled();
  stop();
});

it('tells the other tabs that the own data have changed, apart from a change of the user, and names nothing', async () => {
  const onChange = vi.fn();
  const onUser = vi.fn();
  const stop = listenToTheChangesOfTheProfile(onChange);
  const stopUser = listenToTheOtherTabs(onUser);
  const heard = heardByAnotherTab();

  tellTheChangeOfTheProfile();
  anotherTab.postMessage(PROFILE_CHANGED);

  await expect(heard).resolves.toBe('profile-changed');
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  expect(onUser).not.toHaveBeenCalled();
  stop();
  stopUser();
});

it('tells of the own data through a key of its own in the storage where the channel is missing', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onChange = vi.fn();
  const stop = withoutTheChannel.listenToTheChangesOfTheProfile(onChange);

  withoutTheChannel.tellTheChangeOfTheProfile();
  window.dispatchEvent(new StorageEvent('storage', { key: USER_CHANGED_KEY, newValue: 'x' }));
  expect(onChange).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent('storage', { key: 'ilp.profile-changed', newValue: 'x' }));

  expect(localStorage.getItem('ilp.profile-changed')).toMatch(/^[0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(localStorage.getItem(USER_CHANGED_KEY)).toBeNull();
  expect(onChange).toHaveBeenCalledOnce();
  stop();
});

it('tells of a new password and hears of it apart from any other change', async () => {
  const onPassword = vi.fn();
  const onChange = vi.fn();
  const stop = listenToTheNewPasswords(onPassword);
  const stopChanges = listenToTheChangesOfTheProfile(onChange);
  const heard = heardByAnotherTab();

  tellTheNewPassword();
  anotherTab.postMessage('new-password');

  await expect(heard).resolves.toBe('new-password');
  await vi.waitFor(() => expect(onPassword).toHaveBeenCalledOnce());
  expect(onChange).not.toHaveBeenCalled();
  stop();
  stopChanges();
});

it('tells of a new password through a key of its own where the channel is missing', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');

  withoutTheChannel.tellTheNewPassword();

  expect(localStorage.getItem('ilp.new-password')).not.toBeNull();
  expect(localStorage.getItem('ilp.profile-changed')).toBeNull();
});

it('tells that the groups have changed and hears of it apart from any other change', async () => {
  const onLinks = vi.fn();
  const onChange = vi.fn();
  const stop = listenToTheChangesOfTheLinks(onLinks);
  const stopChanges = listenToTheChangesOfTheProfile(onChange);
  const heard = heardByAnotherTab();

  tellTheChangeOfTheLinks();
  anotherTab.postMessage('learning-links-changed');

  await expect(heard).resolves.toBe('learning-links-changed');
  await vi.waitFor(() => expect(onLinks).toHaveBeenCalledOnce());
  expect(onChange).not.toHaveBeenCalled();
  stop();
  stopChanges();
});

it('tells of the groups through a key of its own where the channel is missing', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');

  withoutTheChannel.tellTheChangeOfTheLinks();

  expect(localStorage.getItem('ilp.learning-links-changed')).not.toBeNull();
  expect(localStorage.getItem('ilp.profile-changed')).toBeNull();
});

it('tells which action is done and hears it from another tab, apart from any other message', async () => {
  const heard = heardByAnotherTab();
  const stopped = vi.fn();
  listenToTheActionsDone(stopped)();
  const onDone = vi.fn();
  const stop = listenToTheActionsDone(onDone);

  tellTheActionDone({ done: 'name', pressedAt: 5 });
  anotherTab.postMessage(PROFILE_CHANGED);
  anotherTab.postMessage(null);
  anotherTab.postMessage(CORRECTION);
  anotherTab.postMessage({ done: 'language', pressedAt: 7 });

  await expect(heard).resolves.toEqual({ done: 'name', pressedAt: 5 });
  await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(onDone.mock.calls).toEqual([[{ done: 'language', pressedAt: 7 }]]);
  expect(stopped).not.toHaveBeenCalled();
  stop();
});

it('tells which action is done through a key of its own where the channel is missing, anew each time', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onDone = vi.fn();
  const stop = withoutTheChannel.listenToTheActionsDone(onDone);

  withoutTheChannel.tellTheActionDone({ done: 'time-zone', pressedAt: 7 });
  const first = localStorage.getItem(ACTION_DONE_KEY);
  withoutTheChannel.tellTheActionDone({ done: 'time-zone', pressedAt: 7 });
  const second = localStorage.getItem(ACTION_DONE_KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: USER_CHANGED_KEY, newValue: 'x' }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'ilp.action-done', newValue: second }));

  expect(first).toMatch(/^time-zone 7 [0-9a-z]+(-[0-9a-z]+){3}$/);
  expect(second).not.toBe(first);
  expect(onDone.mock.calls).toEqual([[{ done: 'time-zone', pressedAt: 7 }]]);
  stop();
  window.dispatchEvent(new StorageEvent('storage', { key: ACTION_DONE_KEY, newValue: first }));
  expect(onDone).toHaveBeenCalledOnce();
});
