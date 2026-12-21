import { afterEach, expect, it, vi } from 'vitest';
import {
  ADDRESS_CORRECTED,
  ADDRESS_CORRECTED_KEY,
  actOnAChangeOfTheUser,
  listenToTheCorrectedAddress,
  tellTheCorrectedAddress,
  canHearTheOtherTabs,
  listenToTheOtherTabs,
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
  expect(told).toMatch(/^[0-9a-f-]{36}$/);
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

  expect(localStorage.getItem(USER_CHANGED_KEY)).toMatch(/^[0-9a-f-]{36}$/);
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

it('tells the other tabs that the own address was corrected, apart from a change of the user', async () => {
  const heard = heardByAnotherTab();
  const onChange = vi.fn();
  const stopTheChange = listenToTheOtherTabs(onChange);
  const onCorrected = vi.fn();
  const stop = listenToTheCorrectedAddress(onCorrected);

  tellTheCorrectedAddress();
  anotherTab.postMessage(ADDRESS_CORRECTED);

  await expect(heard).resolves.toBe(ADDRESS_CORRECTED);
  await vi.waitFor(() => expect(onCorrected).toHaveBeenCalledOnce());
  expect(onChange).not.toHaveBeenCalled();
  stop();
  stopTheChange();
});

it('tells and hears the corrected address through the storage under a key of its own', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onChange = vi.fn();
  const stopTheChange = withoutTheChannel.listenToTheOtherTabs(onChange);
  const onCorrected = vi.fn();
  const stop = withoutTheChannel.listenToTheCorrectedAddress(onCorrected);

  withoutTheChannel.tellTheCorrectedAddress();
  window.dispatchEvent(new StorageEvent('storage', { key: ADDRESS_CORRECTED_KEY, newValue: 'x' }));

  expect(ADDRESS_CORRECTED_KEY).toBe('ilp.address-corrected');
  expect(ADDRESS_CORRECTED).toBe('address-corrected');
  expect(localStorage.getItem(ADDRESS_CORRECTED_KEY)).toMatch(/^[0-9a-f-]{36}$/);
  expect(onCorrected).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
  stop();
  stopTheChange();
});
